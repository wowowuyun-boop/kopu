// 做完一件久一点的事，在回答上方留一行用时。
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import type { NativeChatSettledTurns } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import type { LumaRow } from './chat-rows'

/** Anything quicker leaves nothing behind, and shows no time while it runs. */
export const LONG_SECONDS = 30

/** Kinds that stand together as the Bot's own; a line put between two of them would part them. */
const BESIDE: ReadonlySet<LumaRow['kind']> = new Set(['job', 'exchange', 'asked', 'decided'])

export function placeTook(rows: readonly LumaRow[], messages: readonly NativeChatMessage[], settled: NativeChatSettledTurns): LumaRow[] {
  const placed = [...rows]
  const long: { key: string; seconds: number; from: number; to: number }[] = []
  let open: (typeof long)[number] | null = null
  messages.forEach(({ id, role }, at) => {
    const timed = role === 'user' ? settled.get(id) : undefined
    if (timed === undefined) {
      return
    }
    if (open) {
      open.to = at
    }
    open = { key: id, seconds: timed?.workedSeconds ?? 0, from: at + 1, to: messages.length }
    if (open.seconds >= LONG_SECONDS) {
      long.push(open)
    }
  })
  for (const { key, seconds, from, to } of long) {
    const own = messages.slice(from, to)
    const ids = new Set(own.map(({ id }) => id))
    let at = placed.findIndex((row) => row.kind === 'bot' && ids.has(row.key))
    if (at === -1) {
      continue
    }
    while (at > 0 && BESIDE.has(placed[at - 1]!.kind)) {
      at -= 1
    }
    placed.splice(at, 0, { kind: 'took', key: `took:${key}`, at: placed[at]!.at, seconds, messages: own })
  }
  return placed
}
