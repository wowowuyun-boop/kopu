// How many answers each Bot gave since the owner last looked.
import { lumaLinesSince, ownersTurns, type JournalBot } from './luma-journal'

export function unreadCounts(
  bots: readonly JournalBot[],
  since: Readonly<Record<string, number>>,
  path?: string
): Record<string, number> {
  return Object.fromEntries(
    bots.flatMap((bot) => {
      const at = since[bot.id]
      return at === undefined
        ? []
        : [[bot.id, ownersTurns([bot], at, path).filter(({ said }) => said).length + lumaLinesSince(bot, at, path)]]
    })
  )
}
