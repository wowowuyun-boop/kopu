import type {
  Automation,
  AutomationBotResultsTo
} from '../../shared/automations/automation-definition'
import type { AutomationRun } from '../../shared/automations/history/automation-run'
import type { Bot } from '../../shared/bot-types'
import type { BotRunCompletion } from '../bots/bot-run-results'
import type { BotRunSend, BotTurnEnd, BotTurnWatch } from '../bots/bot-run-turn-watch'
import { pastLimit } from '../luma/luma-limits'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { ConversationKey } from '../external-conversations/external-conversation-types'
import type { BotAutomationSessions, BotRunResults } from './bot-automation-launch'
import { AutomationLaunchWithdrawnError } from './launch/automation-launch-gate'

export type WatchBotRunDelivery = {
  turns: BotTurnWatch
  send: BotRunSend
  results: Pick<BotRunResults, 'deliver'> & Partial<Pick<BotRunResults, 'watch'>>
  sessions: Pick<BotAutomationSessions, 'release'>
  automation: Automation
  run: AutomationRun
  bot: Bot
  runsIn: 'new' | 'chat'
  resultsTo: AutomationBotResultsTo
  threadPost?: ConversationKey
  ownsConversation: boolean
  isOpen?: () => boolean
  signal?: AbortSignal
}

/** Lumako: a run its account's limit cut goes on with the continue, and ends as that does. */
async function throughLimit(
  send: BotRunSend,
  ended: BotTurnEnd,
  results: WatchBotRunDelivery['results'],
  signal: AbortSignal | undefined
): Promise<BotTurnEnd> {
  const host = process.env.LUMA_ROOT ? getStructuredAgentSessionHost() : null
  const { watch } = results
  return host && watch ? pastLimit(host, { send, ended }, () => watch(), signal) : ended
}

/** Watches a bot run's turn to its end, delivers its result, and releases a run-owned chat. */
export async function watchAndDeliverBotRun({
  turns,
  send,
  results,
  sessions,
  automation,
  run,
  bot,
  runsIn,
  resultsTo,
  threadPost,
  ownsConversation,
  isOpen,
  signal
}: WatchBotRunDelivery): Promise<BotRunCompletion> {
  const onAbort = (): void => turns.dispose()
  signal?.addEventListener('abort', onAbort, { once: true })
  let completionSucceeded: boolean | undefined
  try {
    if (signal?.aborted) {
      turns.dispose()
      signal.throwIfAborted()
    }
    const ended = await throughLimit(send, await turns.next(send), results, signal)
    signal?.throwIfAborted()
    // A run that timed out before its prompt landed has already failed; nothing posts for it.
    if (isOpen && !isOpen()) {
      return {
        status: 'dispatch_failed',
        error: new AutomationLaunchWithdrawnError().message
      }
    }
    const delivered = await results.deliver({
      automation,
      run,
      bot,
      target: {
        runsIn,
        resultsTo,
        letBotReact: automation.bot?.letBotReact === true,
        ...(threadPost ? { threadPost } : {})
      },
      sessionId: send.sessionId,
      ended
    })
    completionSucceeded = 'outcome' in ended ? delivered.status === 'completed' : undefined
    return delivered
  } finally {
    signal?.removeEventListener('abort', onAbort)
    // Only a conversation the run started is its own to release.
    if (ownsConversation && !signal?.aborted) {
      // Each event is its own work, also when Run now replays it: no other run supersedes it.
      const reconcile =
        resultsTo !== 'thread' && !run.event && completionSucceeded !== undefined
          ? {
              automationId: automation.id,
              bot,
              scheduledFor: run.scheduledFor,
              succeeded: completionSucceeded
            }
          : undefined
      void sessions.release(send.sessionId, reconcile)
    }
  }
}
