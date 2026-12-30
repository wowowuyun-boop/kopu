// What was really used: the counts DeepSeek itself gave with every answer, from the program's own session logs,
// added up by day and by Bot. Nothing here is estimated, and nothing is sent anywhere but the balance question.
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { Bot } from '../../shared/bot-types'
import { isDshSessionLogPath, selectDshCanonicalGenerationFiles } from '../../shared/dsh-session-log'
import { USAGE_DAYS, type LumaBalance, type LumaUsage, type LumaUsageDay } from '../../shared/luma/views'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { botHomeFolder } from '../bots/bot-home'
import { getDshHome } from '../dsh/hook-settings'
import { openTranscriptReadStream } from '../native-chat/transcript-filesystem/wsl-transcript-fs-access'
import {
  isZstdTranscriptPath,
  zstdTranscriptStream
} from '../native-chat/transcript-streaming/transcript-zstd-decompression'
import { fetchDeepSeekUsage } from '../rate-limits/providers/deepseek/deepseek-fetcher'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import SyncDatabase from '../sqlite/sync-database'
import { journalPath } from './luma-journal'
import { jobsStore, workerSessionOf } from './luma-jobs'
import { readSavedKey } from './luma-keys'

type Spent = { tokens: number; cached: number }
type Log = { id: string | null; cwd: string; days: Map<string, Spent> }

const DAY_MS = 24 * 60 * 60_000
const known = new Map<string, { stamp: string; log: Log }>()

export function dayOf(at: number): string {
  const date = new Date(at)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
}

const count = (value: unknown): number => (typeof value === 'number' && value > 0 ? value : 0)

export async function readLog(lines: AsyncIterable<string>): Promise<Log> {
  const log: Log = { id: null, cwd: '', days: new Map() }
  for await (const line of lines) {
    // Most lines are pieces of answers and tools, and long.
    if (!line.startsWith('{"type":"assistant/message"') && !line.startsWith('{"type":"session"')) {
      continue
    }
    let record: { id?: string; cwd?: string; time?: number; data?: { usage?: Record<string, unknown> } }
    try {
      record = JSON.parse(line)
    } catch {
      continue
    }
    if (record.cwd !== undefined) {
      log.id = record.id ?? null
      log.cwd = record.cwd
    }
    const usage = record.data?.usage
    if (usage && record.time) {
      const day = dayOf(record.time)
      const spent = log.days.get(day) ?? { tokens: 0, cached: 0 }
      const cached = count(usage.cacheReadTokens)
      spent.cached += cached
      spent.tokens += count(usage.inputTokens) + cached + count(usage.cacheWriteTokens) + count(usage.outputTokens)
      log.days.set(day, spent)
    }
  }
  return log
}

async function logs(since: number, root = join(getDshHome(), 'sessions')): Promise<Log[]> {
  const paths = (await readdir(root, { recursive: true }).catch(() => [])).map((path) => join(root, path))
  const files = await Promise.all(
    paths.filter(isDshSessionLogPath).map(async (path) => {
      const info = await stat(path).catch(() => null)
      return info && info.mtimeMs >= since ? [{ path, mtimeMs: info.mtimeMs, stamp: `${info.mtimeMs}:${info.size}` }] : []
    })
  )
  const found: Log[] = []
  for (const { path, stamp } of selectDshCanonicalGenerationFiles(files.flat())) {
    const had = known.get(path)
    if (had?.stamp === stamp) {
      found.push(had.log)
      continue
    }
    try {
      const raw = openTranscriptReadStream(path, {}, 'scan')
      const input = isZstdTranscriptPath(path) ? zstdTranscriptStream(raw) : raw
      const log = await readLog(createInterface({ input, crlfDelay: Infinity }))
      known.set(path, { stamp, log })
      found.push(log)
    } catch (error) {
      console.warn('[luma] a session log could not be read for usage', error)
    }
  }
  return found
}

/** Which Bot each chat was used for, a job's own worker's included, by the id DeepSeek's program knows it by. */
async function chatsOf(runtime: OrcaRuntimeService, bots: readonly Bot[]): Promise<Map<string, string>> {
  const byFolder = new Map(bots.map((bot): [string, string] => [folderWorkspaceKey(bot.folderWorkspaceId), bot.id]))
  const bySession = new Map(
    (await jobsStore().read()).jobs.flatMap(({ botId, dispatches }) =>
      dispatches.flatMap((dispatch): [string, string][] => {
        const session = botId ? workerSessionOf(runtime, dispatch) : null
        return session && botId ? [[session, botId]] : []
      })
    )
  )
  const db = new SyncDatabase(journalPath(), { readonly: true, fileMustExist: true })
  try {
    return new Map(
      db
        .prepare(
          `SELECT session_id, adopted_native_id, json_extract(record_json, '$.location.workspaceId') AS folder
           FROM agent_session_records WHERE adopted_native_id IS NOT NULL`
        )
        .all()
        .flatMap((row): [string, string][] => {
          const bot = byFolder.get(String(row.folder)) ?? bySession.get(String(row.session_id))
          return bot ? [[String(row.adopted_native_id), bot]] : []
        })
    )
  } finally {
    db.close()
  }
}

const folderKey = (path: string): string => path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()

export async function lumaUsage(runtime: OrcaRuntimeService, now = Date.now()): Promise<LumaUsage> {
  const bots: readonly Bot[] = runtime.bots.list()
  const first = new Date(now).setHours(0, 0, 0, 0) - (USAGE_DAYS - 1) * DAY_MS
  const from = dayOf(first)
  const [read, chats] = await Promise.all([
    logs(first),
    chatsOf(runtime, bots)
  ])
  const homes = new Map(bots.map((bot) => [folderKey(botHomeFolder(bot)), bot.id]))
  const days = new Map<string, LumaUsageDay>()
  const add = (day: string, botId: string | null, { tokens, cached }: Spent): void => {
    if (day < from || tokens === 0) {
      return
    }
    const row = days.get(`${day} ${botId}`) ?? { day, botId, tokens: 0, cached: 0 }
    row.tokens += tokens
    row.cached += cached
    days.set(`${day} ${botId}`, row)
  }
  for (const { id, cwd, days: spent } of read) {
    const botId = (id ? chats.get(id) : undefined) ?? homes.get(folderKey(cwd)) ?? null
    spent.forEach((amount, day) => add(day, botId, amount))
  }
  return { days: [...days.values()].toSorted((a, b) => a.day.localeCompare(b.day)) }
}

export async function lumaBalance(home = homedir()): Promise<LumaBalance> {
  const key = await readSavedKey(home)
  if (!key) {
    return { state: 'no-key' }
  }
  const { prepaidBalance, usageMetadata } = await fetchDeepSeekUsage(key, 'saved')
  return prepaidBalance
    ? {
        state: 'ok',
        enough: prepaidBalance.available,
        entries: prepaidBalance.entries.map(({ currencyCode, total }) => ({ currency: currencyCode, total }))
      }
    : { state: usageMetadata?.failureKind === 'stale-token' ? 'refused' : 'failed' }
}
