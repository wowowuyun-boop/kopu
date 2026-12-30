// A Bot given another account or model while it waits for the old one: that wait no longer counts.
import { botOfSession } from '../bots/bot-session-tabs'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { lumaRuntime } from './luma-runtime'

/** When each Bot was last given another account or model. A stop from before that is not gone on with. */
const changedAt = new Map<string, number>()

export function noteModelChanged(botId: string, at = Date.now()): void {
  changedAt.set(botId, at)
  // The sweep writes the cancel down, so it holds after a restart too.
  void getStructuredAgentSessionHost()?.usageLimitContinue.tick()
}

/** The Bot has another model by now: this stop is the owner's to pick up again. */
export function modelChangedSince(sessionId: string, stoppedAt: number | undefined, runtime = lumaRuntime()): boolean {
  if (stoppedAt === undefined || changedAt.size === 0 || !runtime) {
    return false
  }
  const bot = botOfSession(runtime.bots, sessionId)
  return bot !== null && (changedAt.get(bot.id) ?? 0) > stoppedAt
}
