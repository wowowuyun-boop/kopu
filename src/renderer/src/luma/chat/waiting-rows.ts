// 主人说了、它还没看的话：等它做完，还是停在那里等主人发话。状态全由上游的队列给。
import type { QueuedMessageCard } from '../../../../shared/agent-session/view/structured-agent-session-queued-cards'

export type LumaWaiting = {
  id: string
  text: string
  /** It came back unsent. */
  held: boolean
  /** It will not go out by itself: the whole queue stands still (after a stop), or this one alone does. */
  paused: 'queue' | 'one' | null
}

const PAUSED: Partial<Record<QueuedMessageCard['hold'], LumaWaiting['paused']>> = {
  'queue-paused': 'queue',
  paused: 'one'
}

export function waitingRows(cards: readonly QueuedMessageCard[]): LumaWaiting[] {
  return cards.flatMap(({ messageId, text, from, automationRun, state, hold }) =>
    from || automationRun || !text.trim()
      ? []
      : [{ id: messageId, text: text.trim(), held: state === 'returned', paused: PAUSED[hold] ?? null }]
  )
}
