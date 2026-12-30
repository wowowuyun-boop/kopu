import type { LumaCard } from '../../../../../shared/luma/cards/card-format'
import type { LumaDecided } from '../../../../../shared/luma/views'
import type { LumaRow } from '../chat-rows'

/** It holds something to come back to, so only its buttons fold away once pressed. */
export const keepsOpen = (card: LumaCard): boolean =>
  card.parts.some(({ is }) => is === 'tiles' || is === 'points' || is === 'checks' || is === 'metric')

/** 「外卖 ¥418」 as its name and its number. */
export function nameAndNumber(line: string): [string, string] {
  const found = /^(.*\S)\s+([-+]?[¥￥$€]?\s?\d[^\s]*)$/.exec(line)
  return found ? [found[1]!, found[2]!] : [line, '']
}

/** How much of something is used, where its note says so; other percentages are no bar. */
export function shareOf(note: string): number | null {
  const found = /(?:用了|已用|用掉|花了|花掉|完成了?|占)\s*[约大概]*\s*(\d{1,3}(?:\.\d+)?)\s*[%％]/.exec(note)
  return found ? Math.min(1, Number(found[1]) / 100) : null
}

/** Whether these words of the owner's went out, and whether the Bot has begun on them. */
export function sentAndBegun(rows: readonly LumaRow[], words: string, working: boolean): { sent: boolean; begun: boolean } {
  const at = rows.findLastIndex((row) => row.kind === 'me' && row.text.trim() === words.trim())
  const after = at === -1 ? [] : rows.slice(at + 1)
  return {
    sent: at !== -1,
    begun: at !== -1 && (after.some(({ kind }) => kind === 'bot' || kind === 'job' || kind === 'exchange') || (working && !after.some(({ kind }) => kind === 'me')))
  }
}

/** An answered question stays as one line where it was asked. */
export function placeDecided(
  rows: readonly LumaRow[],
  decided: readonly LumaDecided[],
  hasOlder: boolean,
  leaving: string | null
): LumaRow[] {
  if (rows.length === 0 || decided.length === 0) {
    return [...rows]
  }
  const placed = [...rows]
  const first = rows.find((row) => row.at !== null)?.at ?? null
  for (const { item, line, yes, at } of decided) {
    if (item !== leaving && !(hasOlder && first !== null && at < first)) {
      const before = placed.findLastIndex((row) => row.at !== null && row.at <= at)
      placed.splice(before + 1, 0, { kind: 'decided', key: `decided:${item}`, at, line, yes })
    }
  }
  return placed
}
