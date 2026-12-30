import { botRefKey } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import { lumaPinKey, type LumaPin } from '../state/pins'
import type { LumaBotLine } from '../bots/bot-lines'

export type LumaPinned = { key: string; pin: LumaPin; bot: Bot }

/** Pinned bots in the owner's order, and every bot by its last chat (a new one by when it was made).
 *  Pinned pages wait in the saved list until Luma has such pages to open. */
export function arrangeLumaBots(
  bots: readonly Bot[],
  pins: readonly LumaPin[],
  lines: ReadonlyMap<string, LumaBotLine>
): { pinned: LumaPinned[]; all: Bot[] } {
  const byKey = new Map(
    bots.map((bot) => [lumaPinKey({ kind: 'bot', hostId: bot.hostId, id: bot.id }), bot])
  )
  const pinned = pins.flatMap((pin) => {
    const key = lumaPinKey(pin)
    const bot = byKey.get(key)
    return bot ? [{ key, pin, bot }] : []
  })
  const at = (bot: Bot): number => Math.max(lines.get(botRefKey(bot))?.at ?? 0, bot.createdAt)
  return { pinned, all: bots.toSorted((a, b) => at(b) - at(a)) }
}

/** Unpinned bots for the list below: pinned bots never duplicate in 「全部」 or any group. */
export function listUnpinnedBots(
  all: readonly Bot[],
  pinned: readonly LumaPinned[],
  group: { readonly bots: readonly string[] } | undefined
): { listed: Bot[]; allPinnedInGroup: boolean } {
  const pinnedKeys = new Set(pinned.map((entry) => botRefKey(entry.bot)))
  const inGroup = group ? all.filter((bot) => group.bots.includes(bot.id)) : all
  const listed = inGroup.filter((bot) => !pinnedKeys.has(botRefKey(bot)))
  return {
    listed,
    allPinnedInGroup: Boolean(group && inGroup.length > 0 && listed.length === 0)
  }
}

/** When it last spoke, as a list says it: today the time, then 昨天, then the date. */
export function listTime(at: number, now = Date.now()): string {
  const [then, today] = [new Date(at), new Date(now)]
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days <= 0) {
    return `${then.getHours()}:${String(then.getMinutes()).padStart(2, '0')}`
  }
  if (days === 1) {
    return '昨天'
  }
  const date = `${then.getMonth() + 1}月${then.getDate()}日`
  return then.getFullYear() === today.getFullYear() ? date : `${then.getFullYear()}年${date}`
}
