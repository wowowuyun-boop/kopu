// 问别的 Bot 那一行放在聊天里的哪儿：跟在问出去的那一刻后面。
import { cardsAsWords } from '../../../../shared/luma/cards/card-text'
import type { LumaExchange } from '../../../../shared/luma/views'
import type { LumaRow } from './chat-rows'

const SAYS_IT_ASKS = /^(?:好|好的|行|嗯)?(?:另外|顺便|然后)?我(?:这就|马上|先|来|去|再|顺便|也|帮你|替你)*问(?:一下|一声|问|下)?/
const SHORT = 24
/** Those words while they still arrive. */
const MAY_SAY_SO = /^(?:好|好的|行|嗯)?(?:我(?:这就|马上|先|来|去|再|帮你|替你)*)?$/

/** 「我问一下财务」 and no more: the line says that already. */
export function onlySaysItAsks(text: string, who: string): boolean {
  const bare = text.replace(/[\s\p{P}\p{S}]+/gu, '')
  return bare.length <= SHORT + who.length && SAYS_IT_ASKS.test(bare) && !/过|\d/.test(bare)
}

/** The same at the end of words that do say something. */
function withoutAsking(text: string, who: string): string {
  const [, before, last] = /^([\s\S]*[。！？!?.”"\n])\s*([^。！？!?\n]+[。！？!?]?)\s*$/.exec(text) ?? []
  return before?.trim() && last && onlySaysItAsks(last, who) ? before.trim() : text
}

/** `working`: the newest turn still runs, so a question it just put may not be listed yet. */
export function placeExchanges(
  given: readonly LumaRow[],
  exchanges: readonly LumaExchange[],
  hasOlder: boolean,
  working = false
): LumaRow[] {
  const from = given.findLastIndex((row) => row.kind === 'me')
  const rows = given.flatMap((row, at): LumaRow[] => {
    if (row.kind !== 'bot' || !row.asks) {
      return [row]
    }
    const next = given.findIndex((other, index) => index > at && other.kind === 'me')
    const asked = given.findLast((other, index) => index < at && other.kind === 'me')?.at ?? 0
    const till = given[next]?.at ?? Infinity
    const mine = exchanges.filter((exchange) => exchange.at >= asked && exchange.at < till)
    const running = working && at > from
    const bare = row.text.replace(/[\s\p{P}\p{S}]+/gu, '')
    const only = (running && (MAY_SAY_SO.test(bare) || onlySaysItAsks(row.text, ''))) || mine.some(({ who }) => onlySaysItAsks(row.text, who))
    if (only) {
      return row.files.length > 0 || row.images.length > 0 || row.refer ? [row] : []
    }
    const text = mine.reduce((words, { who }) => withoutAsking(words, who), row.text)
    return [text === row.text ? row : { ...row, text }]
  })
  // They can arrive before the chat itself does.
  if (rows.length === 0) {
    return []
  }
  const placed = [...rows]
  const first = rows.find((row) => row.at !== null)?.at ?? null
  for (const exchange of exchanges) {
    if (hasOlder && first !== null && exchange.at < first) {
      continue
    }
    const at = placed.findLastIndex((row) => row.at !== null && row.at <= exchange.at) + 1
    placed.splice(at, 0, { kind: 'exchange', key: `exchange:${exchange.id}`, at: exchange.at, exchange: exchange.answer ? { ...exchange, answer: cardsAsWords(exchange.answer) } : exchange })
    for (const beside of [at + 1, at - 1]) {
      const row = placed[beside]
      if (
        row?.kind === 'bot' &&
        row.files.length === 0 &&
        row.images.length === 0 &&
        !row.refer &&
        (row.at ?? 0) < (exchange.answeredAt ?? Infinity) &&
        onlySaysItAsks(row.text, exchange.who)
      ) {
        placed.splice(beside, 1)
        break
      }
    }
  }
  return placed
}
