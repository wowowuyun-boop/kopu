// An account that ran out, seen from Lumako: whose chats wait for it, and a timed run that is not over until its continue is.
import type { AgentJournalSubmission } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionUsageLimitContinue } from '../../shared/agent-session/lifecycle/stopping/agent-session-usage-limit-continue-wire'
import type { LumaLimitWait } from '../../shared/luma/views'
import { structuredAgentSessionSendTurn } from '../../shared/structured-agent-session-send-turn'
import type { BotRunSend, BotTurnEnd, BotTurnWatch } from '../bots/bot-run-turn-watch'
import { botOfSession } from '../bots/bot-session-tabs'
import { observeStructuredSend } from '../native-chat/agent-session-wire/delivery/structured-agent-session-send-observation'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

/** Waiting, and to go on by itself: nothing else may be put into that chat, or the wait would end. */
export const waitsForLimit = (limit: AgentSessionUsageLimitContinue | undefined): boolean => limit?.state === 'scheduled'

export const limitOf = (sessionId: string): AgentSessionUsageLimitContinue | undefined =>
  getStructuredAgentSessionHost()?.readStatusSummary(sessionId)?.usageLimitContinue

/** Every Bot's chats that will go on by themselves, soonest first. */
export function limitWaits(runtime: Pick<OrcaRuntimeService, 'bots'>): LumaLimitWait[] {
  const store = getStructuredAgentSessionHost()?.deps.store
  const open = store ? new Set([...store.listVisibleSessionIds(), ...store.listBackgroundSessionIds()]) : []
  return [...open]
    .flatMap((sessionId): LumaLimitWait[] => {
      const limit = limitOf(sessionId)
      const bot = limit && waitsForLimit(limit) ? botOfSession(runtime.bots, sessionId) : null
      return limit && bot
        ? [
            {
              botId: bot.id,
              who: bot.name,
              sessionId,
              isHome: bot.chatSessionId === sessionId,
              turnItemId: limit.turnItemId,
              resetsAt: limit.resetsAt,
              at: limit.continueAt ?? limit.resetsAt,
              guessed: limit.guessed === true
            }
          ]
        : []
    })
    .toSorted((a, b) => a.at - b.at)
}

const LOOK_MS = 3_000
/** A continue on its way out is neither waiting nor there yet for a moment. */
const GONE_AFTER = 5
const CONTINUE_ID = /^\d{13}-[0-9a-f]{32}$/

export type LimitHost = Pick<StructuredAgentSessionHost, 'journalReads' | 'currentWork'> & {
  usageLimitContinue: Pick<StructuredAgentSessionHost['usageLimitContinue'], 'disposition'>
}

/** The continue that answers the turn `send` opened: the very next words in that chat, and Orca's. */
export function continueAfter(accepted: readonly AgentJournalSubmission[]): AgentJournalSubmission | null {
  const next = accepted[0]
  return next?.origin === 'host' && CONTINUE_ID.test(next.clientMessageId) ? next : null
}

async function goneOn(host: LimitHost, send: BotRunSend, signal: AbortSignal | undefined): Promise<BotRunSend | null> {
  const { journal } = await observeStructuredSend(host, send, { withoutToolOutput: true }, signal ? { signal } : {})
  const placed = structuredAgentSessionSendTurn(journal, send)
  const turn = placed.kind === 'turn' ? placed.itemId : placed.kind === 'shared' ? placed.turn?.itemId : undefined
  if (!turn) {
    return null
  }
  const opened =
    journal.submissions.findLast(({ queuedMessageId }) => queuedMessageId === send.clientMessageId) ??
    journal.submissions.find(({ clientMessageId }) => clientMessageId === send.clientMessageId)
  for (let gone = 0; gone < GONE_AFTER; ) {
    signal?.throwIfAborted()
    const reads = await host.journalReads(send.sessionId)
    const { submissions } = await reads.input({ kind: 'accepted-inputs-after', sequence: opened?.submittedSequence ?? 0 })
    const later = submissions.filter(({ clientMessageId }) => clientMessageId !== opened?.clientMessageId)
    const next = continueAfter(later)
    if (next) {
      return { sessionId: send.sessionId, clientMessageId: next.clientMessageId, fingerprint: next.payloadFingerprint }
    }
    if (later.length > 0) {
      return null
    }
    gone = (await host.usageLimitContinue.disposition(send.sessionId, turn)) === 'pending' ? 0 : gone + 1
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
  }
  return null
}

/** How a timed run ended once every continue of it is over too; a run cut by the limit is still the same run. */
export async function pastLimit(
  host: LimitHost,
  first: { send: BotRunSend; ended: BotTurnEnd },
  watch: () => Promise<BotTurnWatch>,
  signal?: AbortSignal
): Promise<BotTurnEnd> {
  let { send, ended } = first
  while ('outcome' in ended && ended.outcome === 'failure' && !ended.refused) {
    const next = await goneOn(host, send, signal)
    if (!next) {
      return ended
    }
    const turns = await watch()
    const stop = (): void => turns.dispose()
    signal?.addEventListener('abort', stop, { once: true })
    try {
      ended = await turns.next(next)
    } finally {
      signal?.removeEventListener('abort', stop)
    }
    send = next
  }
  return ended
}
