// Every total a Bot says or a dashboard draws comes from here, out of the entries that count now.
import { inSpan, monthOf, spanOf, weekOf, type DaySpan } from './days'
import { addUp, average, compare, minus } from './numbers'
import { hasNumbers, TALLY_OPENS_AT, type TALLY_BY, type TallyEntry, type TallyMatter } from './tally-contract'

const orderOf = ({ id }: TallyEntry): number => Number(id.slice(1))
/** Oldest first by the day they count for; of one day, the one noted last comes last. */
export const inOrder = (entries: readonly TallyEntry[]): TallyEntry[] =>
  entries.toSorted((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : orderOf(a) - orderOf(b)))

export type TallyPick = { span?: Pick<DaySpan, 'from' | 'to'>; kind?: string; find?: string }
export const pickEntries = (matter: Pick<TallyMatter, 'entries'>, { span, kind, find }: TallyPick = {}): TallyEntry[] =>
  inOrder(
    matter.entries.filter(
      (entry) =>
        !entry.gone &&
        (!span || inSpan(entry.day, span)) &&
        (kind === undefined || entry.kind === kind) &&
        (find === undefined || entry.name.toLowerCase().includes(find.toLowerCase()))
    )
  )

export type TallySum = {
  count: number
  /** What is added up; null in any other matter. */
  total: string | null
  /** Of a matter where the newest counts. `change`: since the first of these. */
  latest: { num: string; day: string } | null
  change: string | null
  least: string | null
  most: string | null
  average: string | null
  /** Ticked off; null where nothing is. */
  done: number | null
}
export function sumUp({ how }: Pick<TallyMatter, 'how'>, picked: readonly TallyEntry[]): TallySum {
  const entries = inOrder(picked)
  const nums = hasNumbers(how) ? entries.flatMap(({ num }) => (num === null ? [] : [num])) : []
  const last = how === 'latest' ? entries.at(-1) : undefined
  const sorted = nums.toSorted(compare)
  return {
    count: entries.length,
    total: how === 'sum' ? addUp(nums) : null,
    latest: last?.num ? { num: last.num, day: last.day } : null,
    change: how === 'latest' && nums.length > 1 ? minus(nums.at(-1)!, nums[0]!) : null,
    least: how === 'latest' ? (sorted[0] ?? null) : null,
    most: how === 'latest' ? (sorted.at(-1) ?? null) : null,
    average: how === 'latest' ? average(nums) : null,
    done: how === 'tick' ? entries.filter(({ done }) => done !== null).length : null
  }
}

export type TallyBy = (typeof TALLY_BY)[number]
/** `key`: the day, the Monday of the week, `2026-12`, or the kind; '' for entries without one. */
export type TallyGroup = { key: string; sum: TallySum }
const keyOf = (entry: TallyEntry, by: TallyBy): string =>
  by === 'kind' ? (entry.kind ?? '') : by === 'day' ? entry.day : by === 'week' ? weekOf(entry.day) : monthOf(entry.day)

/** Days in order; kinds with the largest first. Days with nothing are left out. */
export function groupUp(matter: Pick<TallyMatter, 'how'>, picked: readonly TallyEntry[], by: TallyBy): TallyGroup[] {
  const groups = new Map<string, TallyEntry[]>()
  for (const entry of inOrder(picked)) {
    const key = keyOf(entry, by)
    groups.set(key, [...(groups.get(key) ?? []), entry])
  }
  const made = [...groups].map(([key, entries]) => ({ key, sum: sumUp(matter, entries) }))
  return by === 'kind'
    ? made.toSorted((a, b) => (a.sum.total !== null && b.sum.total !== null ? compare(b.sum.total, a.sum.total) : b.sum.count - a.sum.count))
    : made
}

/** What the owner set for a day, a week or a month, against what is there now; `left` below zero is over it. */
export function limitNow(matter: TallyMatter, today: string): { span: DaySpan; limit: string; used: string; left: string } | null {
  if (!matter.limit || matter.how !== 'sum') {
    return null
  }
  const span = spanOf(matter.limit.per, today)
  const used = sumUp(matter, pickEntries(matter, { span })).total ?? '0'
  return { span, limit: matter.limit.num, used, left: minus(matter.limit.num, used) }
}

/** Whether its dashboard should come up by itself now: at the third entry that stands, once, and never after the owner closed it. */
export const opensNow = (matter: Pick<TallyMatter, 'entries' | 'openedAt' | 'closedAt'>): boolean =>
  matter.openedAt === null && matter.closedAt === null && matter.entries.filter(({ gone }) => !gone).length >= TALLY_OPENS_AT
