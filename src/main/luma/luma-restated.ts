// A Bot changes a fact by rewriting its line. Orca puts back any line a chat's own write dropped, since a whole
// file rewritten from an old copy loses facts; a line that came back in new words was changed, not lost.
import { applyBotMemoryChange, botMemoryChange } from '../../shared/bot-memory-lines'
import { sharedPart } from './luma-words'

/** `before` less the lines `now` states anew. */
export function withoutRestated(before: string, now: string): string {
  const { added, removed } = botMemoryChange(before, now)
  const free = [...added]
  const changed = removed.filter(({ line }) => {
    const at = free.findIndex((next) => sharedPart(next.line, line) >= 0.4)
    if (at !== -1) {
      free.splice(at, 1)
    }
    return at !== -1
  })
  return changed.length === 0 ? before : applyBotMemoryChange(before, { added: [], removed: changed })
}
