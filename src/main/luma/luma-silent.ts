// A question one Bot asked another for the owner, and nothing came back. Orca wakes the Bot that asked, which then
// says so itself; when it does not, or nobody woke it, the owner hears it from here, once, in the same chat.
import { parseOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import { TOLD } from '../../shared/luma/bot-mail'
import { SILENT_LINE } from '../../shared/luma/silent-line'
import { writeInChatThrough } from '../bots/bot-chat-status-line'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { asking } from './luma-asked-line'
import { exchangesOf, lettersOf, openAskers, tellSilent } from './luma-exchanges'
import { saidSince } from './luma-last-said'

const LOOK_MS = 3_000
/** Its turn is over, and its letter may still be on the way. */
const SETTLES_MS = 5_000
/** A chat not running yet takes this long to start, and longer when the computer is busy. */
const STARTS_MS = 60_000
/** For the Bot that asked to be woken and speak. */
const WAKES_MS = 20_000
const LONG_MS = 5 * 60_000
/** Older ones were never waited for by anybody still looking. */
const DAY_MS = 24 * 60 * 60_000

export type Asked = {
  status: 'working' | 'attention' | 'idle' | null | undefined
  /** When its newest turn ended or began. */
  since: number | undefined
  failed: boolean
}

/** What to tell the owner about an unanswered question; null: it may still be answered. */
export function silentWords(who: string, askedAt: number, asked: Asked, now: number, told = false): string | null {
  const waited = now - askedAt
  if (asked.status === 'attention') {
    return waited > STARTS_MS ? `${who}有操作待确认，确认后将继续回复。` : null
  }
  if (asked.status === 'working') {
    return waited > LONG_MS ? `${who}已超过 5 分钟未回复，收到回复后将通知你。` : null
  }
  const took = asked.since !== undefined && asked.since > askedAt
  if (took ? now - asked.since! < SETTLES_MS : waited < STARTS_MS) {
    return null
  }
  const missed = told ? '无法确认是否已记录，请查看对应对话' : '请重试'
  return asked.failed && took ? `${who}处理失败，${missed}。` : `${who}未回复，${missed}。`
}

/** Whether the Bot that asked, woken at `noticedAt`, has told the owner; null while it still may. */
export function askerTold(
  noticedAt: number,
  asker: { status?: string | null; said: boolean },
  now: number
): boolean | null {
  if (asker.status === 'working' || asker.status === 'attention') {
    return null
  }
  if (asker.said) {
    return true
  }
  return now - noticedAt < WAKES_MS ? null : false
}

const watched = new Set<string>()
export const watchAsker = (sessionId: string): void => void watched.add(sessionId)

async function lookAt(runtime: OrcaRuntimeService, sessionId: string, now: number): Promise<void> {
  const host = getStructuredAgentSessionHost()
  const letters = new Map(lettersOf(sessionId).map((letter) => [letter.id, letter]))
  const newest = (await exchangesOf(runtime, sessionId)).filter(({ at }) => now - at < DAY_MS)
  const last = newest.at(-1)
  if (last && last.answer === null) {
    asking.set(sessionId, { who: last.who, said: asking.get(sessionId)?.said ?? null, at: last.at })
  } else {
    asking.delete(sessionId)
  }
  const open = newest.filter(({ answer, told }) => answer === null && !told)
  for (const { id, who, at, question } of open) {
    const letter = letters.get(id)
    const session = letter ? parseOrcaSessionAddress(letter.to) : null
    const summary = session ? host?.readStatusSummary(session) : null
    const words = silentWords(who, at, { status: summary?.status, since: summary?.statusStartedAt, failed: summary?.turnOutcome === 'failure' }, now, question.startsWith(TOLD))
    if (letter?.noticedAt) {
      const mine = host?.readStatusSummary(sessionId)
      const told = askerTold(letter.noticedAt, { status: mine?.status, said: saidSince(sessionId, letter.noticedAt) }, now)
      if (told) {
        await tellSilent(id)
      }
      if (told !== false) {
        continue
      }
    }
    if (words && host && (await writeInChatThrough(host, sessionId, { kind: 'status', text: words }, `${SILENT_LINE}:`, id))) {
      await tellSilent(id)
      asking.set(sessionId, { who, said: words, at: now })
    }
  }
  if (open.length === 0) {
    watched.delete(sessionId)
  }
}

export function startSilentWatch(runtime: OrcaRuntimeService): void {
  openAskers(Date.now() - DAY_MS).forEach(watchAsker)
  let looking = false
  setInterval(() => {
    if (looking || watched.size === 0) {
      return
    }
    looking = true
    void Promise.all([...watched].map((sessionId) => lookAt(runtime, sessionId, Date.now())))
      .catch((error: unknown) => console.warn('[luma] an unanswered question was not looked at', error))
      .finally(() => {
        looking = false
      })
  }, LOOK_MS).unref()
}
