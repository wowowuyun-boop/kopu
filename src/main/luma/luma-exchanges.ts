// What one Bot asked another for the owner, and what came back, from the letters themselves. Orca clears old
// letters away; these stay, so an old chat still says whom it asked.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { formatOrcaSessionAddress, isOrcaSessionId, parseOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import type { LumaExchange } from '../../shared/luma/views'
import { botOfSession } from '../bots/bot-session-tabs'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import SyncDatabase from '../sqlite/sync-database'
import { createLumaStore, type LumaStore } from './luma-store'

type Saved = Omit<LumaExchange, 'state'> & { sessionId: string }
type Letter = Omit<Saved, 'botId' | 'who' | 'told'> & {
  to: string
  /** When Orca itself wrote back that none is coming, which also wakes the Bot that asked. */
  noticedAt: number | null
}
/** Orca's own word on an unanswered question is no answer of the other Bot's. */
const NOT_A_NOTICE = `coalesce(r.payload, '') NOT LIKE '%"botRequestNotice"%'`
const KEPT = 2_000
/** Longer than this with the other one doing nothing, and no answer is on its way. */
const QUIET_MS = 90_000

let store: LumaStore<{ exchanges: Saved[] }> | null = null
const exchangesStore = (): LumaStore<{ exchanges: Saved[] }> =>
  (store ??= createLumaStore('exchanges', () => ({ exchanges: [] })))

/** Saved to the second only; the send's own id starts with the moment. */
function sentAt(row: Record<string, unknown>, id: 'operation' | 'answer_operation', made: 'created' | 'answered'): number {
  const moment = /^(\d{13})-/.exec(String(row[id] ?? ''))?.[1]
  return moment ? Number(moment) : Date.parse(`${String(row[made]).replace(' ', 'T')}Z`)
}

/** The questions `sessionId` sent to other Bots, oldest first, each with its first answer. */
export function lettersOf(sessionId: string, path = join(getProfileUserDataPath(), 'orchestration.db')): Letter[] {
  if (!isOrcaSessionId(sessionId)) {
    return []
  }
  const db = new SyncDatabase(path, { readonly: true, fileMustExist: true })
  try {
    return db
      .prepare(
        `SELECT q.id, q.to_handle, q.body, q.created_at AS created, q.whole_offer_operation_id AS operation,
           a.body AS answer, a.created_at AS answered, a.whole_offer_operation_id AS answer_operation,
           (SELECT max(r.created_at) FROM messages r WHERE r.thread_id = q.id AND r.reply_to = q.id AND NOT ${NOT_A_NOTICE}) AS noticed
         FROM messages q
         LEFT JOIN messages a ON a.sequence = (SELECT min(r.sequence) FROM messages r WHERE r.thread_id = q.id AND r.reply_to = q.id AND ${NOT_A_NOTICE})
         WHERE q.from_handle = ? AND q.type = 'question' AND q.payload LIKE '%"botRequest"%' ORDER BY q.sequence`
      )
      .all(formatOrcaSessionAddress(sessionId))
      .map((row) => ({
        id: String(row.id),
        sessionId,
        to: String(row.to_handle),
        question: String(row.body).trim(),
        at: sentAt(row, 'operation', 'created'),
        answer: row.answer === null ? null : String(row.answer).trim(),
        answeredAt: row.answer === null ? null : sentAt(row, 'answer_operation', 'answered'),
        noticedAt: row.noticed === null ? null : Date.parse(`${String(row.noticed).replace(' ', 'T')}Z`)
      }))
  } finally {
    db.close()
  }
}

/** Chats with a question of theirs unanswered since `since`. */
export function openAskers(since: number, path = join(getProfileUserDataPath(), 'orchestration.db')): string[] {
  // Not there before the first letter of a new install.
  if (!existsSync(path)) {
    return []
  }
  try {
    const db = new SyncDatabase(path, { readonly: true, fileMustExist: true })
    try {
      return db
        .prepare(
          `SELECT DISTINCT q.from_handle AS asker FROM messages q
           WHERE q.type = 'question' AND q.payload LIKE '%"botRequest"%' AND q.created_at > datetime(?, 'unixepoch')
             AND NOT EXISTS (SELECT 1 FROM messages r WHERE r.thread_id = q.id AND r.reply_to = q.id AND ${NOT_A_NOTICE})`
        )
        .all(Math.floor(since / 1_000))
        .flatMap(({ asker }) => parseOrcaSessionAddress(String(asker)) ?? [])
    } finally {
      db.close()
    }
  } catch (error) {
    console.warn('[luma] open questions were not read', error)
    return []
  }
}

/** The owner has been told that this one went unanswered. */
export const tellSilent = (id: string): Promise<void> =>
  exchangesStore().update((state) => {
    const entry = state.exchanges.find((exchange) => exchange.id === id)
    if (entry) {
      entry.told = true
    }
  })

export async function exchangesOf(
  runtime: Pick<OrcaRuntimeService, 'bots'>,
  sessionId: string,
  now = Date.now()
): Promise<LumaExchange[]> {
  const letters = lettersOf(sessionId)
  const known = new Map(
    (await exchangesStore().read()).exchanges.filter((entry) => entry.sessionId === sessionId).map((entry) => [entry.id, entry])
  )
  const given = new Set(letters.flatMap(({ id, noticedAt }) => (noticedAt === null ? [] : [id])))
  const changed = letters.flatMap(({ to, noticedAt: _noticed, ...letter }): Saved[] => {
    const had = known.get(letter.id)
    if (had && had.answer === letter.answer) {
      return []
    }
    const session = parseOrcaSessionAddress(to)
    const bot = had || !session ? null : botOfSession(runtime.bots, session)
    return [{ ...letter, ...(had?.told ? { told: true as const } : {}), botId: had?.botId ?? bot?.id ?? null, who: had?.who ?? bot?.name ?? '别的 Bot' }]
  })
  if (changed.length > 0) {
    changed.forEach((entry) => known.set(entry.id, entry))
    const ids = new Set(changed.map(({ id }) => id))
    await exchangesStore().update((state) => {
      state.exchanges = [...state.exchanges.filter(({ id }) => !ids.has(id)), ...changed].slice(-KEPT)
    })
  }
  const reached = new Map(letters.map(({ id, to }) => [id, parseOrcaSessionAddress(to)]))
  const working = (id: string): boolean => {
    const session = reached.get(id)
    return session ? getStructuredAgentSessionHost()?.readStatusSummary(session)?.status === 'working' : false
  }
  return [...known.values()]
    .toSorted((a, b) => a.at - b.at)
    .map(({ sessionId: _session, ...entry }) => ({
      ...entry,
      state: entry.answer !== null ? 'answered' : entry.told || given.has(entry.id) ? 'silent' : working(entry.id) ? 'thinking' : now - entry.at < QUIET_MS ? 'asking' : 'silent'
    }))
}
