// Everything Bots made for the owner: what jobs delivered, and what a Bot wrote itself in a chat. The chats are
// read once each; what was found is kept, so a file stays listed after its chat is gone.
import { createHash } from 'node:crypto'
import type { Stats } from 'node:fs'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, normalize } from 'node:path'
import type { Bot } from '../../shared/bot-types'
import { letterDrafts } from '../../shared/luma/bot-mail'
import { handedPaths, inScratch, tablePaths, writtenPaths } from '../../shared/luma/handed-files'
import type { LumaChatFile, LumaMadeFile } from '../../shared/luma/views'
import { botHomeFolder } from '../bots/bot-home'
import { deliveredIn, fileKind, findMadeNow, listFiles } from './luma-files'
import { ownersTurns, pagesShownIn, type OwnersTurn } from './luma-journal'
import { createLumaStore, type LumaStore } from './luma-store'
import { workFolders } from './luma-workspace'

type MadeRow = {
  path: string
  botId: string
  at: number
  sessionId?: string
  /** A page kept where pages shown in the chat are, that its reply handed over by name all the same. */
  named?: true
}
type MadeState = {
  /** Up to when chats were read. */
  through: number
  files: MadeRow[]
}
const KEPT = 3_000
/** Clocks of a file and of the chat differ by a moment. */
const SLACK_MS = 3_000
/** Two chats can end in one order and be saved in the other. */
const AGAIN_MS = 60_000

let store: LumaStore<MadeState> | null = null
const madeStore = (): LumaStore<MadeState> =>
  (store ??= createLumaStore<MadeState>('made', () => ({ through: 0, files: [] })))

const keyOf = (path: string): string => (process.platform === 'win32' ? path.toLowerCase() : path)

const placed = (path: string, folder: string): string => {
  const clean = path.replace(/^file:\/\/\/?/i, '')
  return normalize(
    isAbsolute(clean) ? clean : /^~[\\/]/.test(clean) ? join(homedir(), clean.slice(2)) : join(folder, clean)
  )
}

/** A file only read or talked about is not made: it has to have been written while the turn ran. */
export async function madeIn(turn: OwnersTurn, folder: string, work?: readonly string[]): Promise<MadeRow[]> {
  const drafts = turn.calls.flatMap(({ input }) => letterDrafts(input)).map((path) => keyOf(placed(path, folder)))
  const written = turn.calls.flatMap(writtenPaths)
  const wrote = new Set(written.map((path) => keyOf(placed(path, folder))))
  const names = [...new Set([...handedPaths(turn.said, written, turn.pages), ...turn.calls.flatMap(tablePaths)])]
  const infoOf = (path: string): Promise<Stats | null> => stat(path).catch(() => null)
  const lost = (await Promise.all(names.map(async (name) => ((await infoOf(placed(name, folder))) ? [] : [name])))).flat()
  // Named without saying where, and not in the Bot's own folder: where Bots put their work.
  const elsewhere = lost.length > 0 ? await findMadeNow(lost, folder, Date.now(), work) : {}
  const found = await Promise.all(
    names.map(async (named): Promise<MadeRow[]> => {
      const path = elsewhere[named] ?? placed(named, folder)
      const info = await infoOf(path)
      const during = (at: number): boolean => at >= turn.startedAt - SLACK_MS && at <= turn.endedAt + SLACK_MS
      const loose = inScratch(path)
      return !drafts.includes(keyOf(path)) &&
        (!loose || turn.said.includes(basename(path))) &&
        info?.isFile() &&
        (wrote.has(keyOf(path)) || during(info.mtimeMs) || during(info.birthtimeMs))
        ? [{ path, botId: turn.botId, at: turn.endedAt, sessionId: turn.sessionId, ...(loose ? { named: true as const } : {}) }]
        : []
    })
  )
  return found.flat()
}

/** Reads the turns ended since the last time. */
async function readTurns(bots: readonly Bot[]): Promise<void> {
  const { through } = await madeStore().read()
  const folders = new Map(bots.map((bot) => [bot.id, botHomeFolder(bot)]))
  const turns = ownersTurns(bots, Math.max(0, through - AGAIN_MS))
  if (turns.some(({ endedAt }) => endedAt > through)) {
    const fresh = (await Promise.all(turns.map(async (turn) => madeIn(turn, folders.get(turn.botId)!, await workFolders(turn.botId))))).flat()
    await madeStore().update((state) => {
      state.through = Math.max(state.through, ...turns.map(({ endedAt }) => endedAt))
      const had = new Set(state.files.map(({ path, at }) => `${at} ${path}`))
      state.files = [...state.files, ...fresh.filter(({ path, at }) => !had.has(`${at} ${path}`))].slice(-KEPT)
    })
  }
}

export const madePaths = async (): Promise<string[]> => (await madeStore().read()).files.map(({ path }) => path)

let reading: Promise<void> | null = null
let readAt = 0
const FRESH_MS = 1_500

/** What one chat's Bot made for the owner there, each with its moment: the same records the page of everything made and
 *  「今天」 read, so none of them shows a file the others leave out. */
export async function filesOfChat(bots: readonly Bot[], sessionId: string): Promise<LumaChatFile[]> {
  if (!reading && Date.now() - readAt > FRESH_MS) {
    reading = readTurns(bots).finally(() => {
      reading = null
      readAt = Date.now()
    })
  }
  await reading
  const own = (await madeStore().read()).files.filter((row) => row.sessionId === sessionId && (!inScratch(row.path) || row.named))
  const delivered = await deliveredIn(sessionId)
  const shown = delivered.some(({ path }) => inScratch(path)) ? pagesShownIn(sessionId) : new Set<string>()
  return [...own, ...delivered.filter(({ path }) => !inScratch(path) || !shown.has(basename(path).toLowerCase()))]
    .map(({ path, at }) => ({ path, at }))
    .toSorted((a, b) => a.at - b.at)
}

export async function madeFiles(bots: readonly Bot[]): Promise<LumaMadeFile[]> {
  await readTurns(bots)
  const own = (await madeStore().read()).files
  const delivered = (await listFiles({ limit: KEPT })).toReversed()
  const all = new Map<string, LumaMadeFile>()
  for (const { path, botId, at, sessionId = null, named } of own) {
    // Listed before such pages were told apart.
    if (inScratch(path) && !named) {
      continue
    }
    const info = await stat(path).catch(() => null)
    all.set(keyOf(path), {
      id: createHash('sha256').update(keyOf(path)).digest('hex').slice(0, 12),
      name: basename(path),
      kind: fileKind(path),
      path,
      size: info?.size ?? null,
      exists: info?.isFile() === true,
      at,
      botId,
      sessionId
    })
  }
  for (const { id, name, kind, path, size, exists, at, botId, sessionId } of delivered) {
    if (inScratch(path) && pagesShownIn(sessionId).has(basename(path).toLowerCase())) {
      continue
    }
    const known = all.get(keyOf(path))
    if (!known || known.at <= at) {
      all.set(keyOf(path), { id, name, kind, path, size, exists, at, botId, sessionId })
    }
  }
  listed = new Set(all.keys())
  return [...all.values()].toSorted((a, b) => b.at - a.at)
}

let listed: ReadonlySet<string> = new Set()
/** Only what the page shows may be looked into. */
export const isMade = (path: string): boolean => listed.has(keyOf(path))
