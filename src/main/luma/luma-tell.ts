// A word to the owner from Windows itself, for when no window of Lumako is there to show it.
import type { Bot } from '../../shared/bot-types'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { getRuntimeDesktopSurface } from '../runtime/construction/runtime-desktop-surface'

const LONGEST = 160
/** Orca tells of the same turn a moment before or after; the owner hears it once. */
const TWICE_MS = 30_000
const ORCA_WAITS_MS = 1_500
let inSight = (): boolean => true
let toldAt = 0
const told = new Map<string, number>()

/** The desktop says whether a window can be seen; without one, nothing is told twice. */
export const setLumaInSight = (seen: () => boolean): void => {
  inSight = seen
}

/** When the owner was last told something this way: clicking on it needs Lumako still there. */
export const lastToldAt = (): number => toldAt

/** Markdown as plain words, short enough for a note beside the clock. */
export function plainNote(text: string): string {
  const plain = text
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > LONGEST ? `${plain.slice(0, LONGEST - 1)}…` : plain
}

const noteTold = (home: string): void => {
  toldAt = Date.now()
  told.set(home, toldAt)
}
const toldJustNow = (home: string): boolean => Date.now() - (told.get(home) ?? 0) < TWICE_MS

/** `unlessTold`: Orca tells of this too, so not again when it just did. */
export function tellOwner(bot: Pick<Bot, 'id' | 'name' | 'folderWorkspaceId'>, text: string, unlessTold = false): void {
  const body = plainNote(text)
  const home = folderWorkspaceKey(bot.folderWorkspaceId)
  if (!body || inSight() || (unlessTold && toldJustNow(home))) {
    return
  }
  noteTold(home)
  getRuntimeDesktopSurface().showNotification({ title: bot.name, body, worktreeId: home, botId: bot.id })
}

/** Orca's own note about a Bot's turn: held a moment, and dropped when Lumako has told of it better. */
export async function afterLuma<T>(home: string | undefined, show: () => T | Promise<T>, dropped: T): Promise<T> {
  if (home) {
    await new Promise((resolve) => setTimeout(resolve, ORCA_WAITS_MS))
    if (toldJustNow(home)) {
      return dropped
    }
    noteTold(home)
  }
  return show()
}
