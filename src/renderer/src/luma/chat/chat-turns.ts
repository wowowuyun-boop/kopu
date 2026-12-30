// 把一条条消息分成「谁连着说的几句」：靠在一起。
import type { LumaRow } from './chat-rows'

export type LumaTurn = { who: 'me' | 'bot' | null; key: string; at: number | null; rows: LumaRow[] }

const WHO: Record<LumaRow['kind'], LumaTurn['who']> = {
  me: 'me',
  added: 'me',
  bot: 'bot',
  job: 'bot',
  exchange: 'bot',
  asked: 'bot',
  decided: 'bot',
  when: null,
  timer: null,
  took: null,
  limit: 'bot',
  'goes-on': null,
  trouble: null,
  mail: null
}

export function lumaTurns(rows: readonly LumaRow[]): LumaTurn[] {
  const turns: LumaTurn[] = []
  for (const row of rows) {
    const who = WHO[row.kind]
    const last = turns.at(-1)
    if (who && last?.who === who) {
      last.rows.push(row)
    } else {
      turns.push({ who, key: row.key, at: row.at, rows: [row] })
    }
  }
  return turns
}

/** Rows that came since the last look, to be shown arriving: not a chat just opened, not older lines found
 *  above, and not words already there under another id (a message is renamed once it is saved). */
export function arrived(before: readonly LumaRow[] | null, now: readonly LumaRow[]): ReadonlySet<string> {
  if (!before) {
    return new Set()
  }
  const had = new Set(before.map(({ key }) => key))
  const gone = before.filter(({ key }) => !now.some((row) => row.key === key))
  const firstKnown = now.findIndex(({ key }) => had.has(key))
  return new Set(
    now.flatMap((row, index) => {
      const renamed = gone.some((old) => old.kind === row.kind && 'text' in old && 'text' in row && old.text === row.text)
      return had.has(row.key) || renamed || (index < firstKnown && before.length > 0) ? [] : [row.key]
    })
  )
}
