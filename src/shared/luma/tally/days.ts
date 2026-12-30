// Days as the owner's calendar has them: `2026-12-26`, never an instant, so an entry stays on its day when the computer
// is taken to another time zone. Weeks start on Monday.

const two = (value: number): string => String(value).padStart(2, '0')
const written = (date: Date): string => `${String(date.getUTCFullYear()).padStart(4, '0')}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

/** The day it is where this computer is. */
export const dayAt = (at: number): string => {
  const date = new Date(at)
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/** One that is on the calendar: no 2026-02-30. */
export function isDay(text: string): boolean {
  const [, year, month, day] = DAY.exec(text) ?? []
  return year !== undefined && Number(year) >= 2000 && written(new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))) === text
}

const parts = (day: string): [number, number, number] => day.split('-').map(Number) as [number, number, number]
export const daysAfter = (day: string, count: number): string => {
  const [year, month, date] = parts(day)
  return written(new Date(Date.UTC(year, month - 1, date + count)))
}
/** 0 Monday to 6 Sunday. */
export const weekdayOf = (day: string): number => {
  const [year, month, date] = parts(day)
  return (new Date(Date.UTC(year, month - 1, date)).getUTCDay() + 6) % 7
}
export const weekOf = (day: string): string => daysAfter(day, -weekdayOf(day))
export const monthOf = (day: string): string => day.slice(0, 7)
const monthSpan = (month: string, label: string): DaySpan => {
  const [year, of] = month.split('-').map(Number) as [number, number]
  return { from: `${month}-01`, to: written(new Date(Date.UTC(year, of, 0))), label }
}
const monthBefore = (day: string): string => monthOf(daysAfter(`${monthOf(day)}-01`, -1))

/** Both ends counted; null leaves one open. */
export type DaySpan = { from: string | null; to: string | null; label: string }
export type Per = 'day' | 'week' | 'month'

/** The day, week or month `today` is in. */
export const spanOf = (per: Per, today: string): DaySpan =>
  per === 'day'
    ? { from: today, to: today, label: '今天' }
    : per === 'week'
      ? { from: weekOf(today), to: daysAfter(weekOf(today), 6), label: '这周' }
      : monthSpan(monthOf(today), '这个月')

const DAYS_NAMED: Record<string, number> = {
  今天: 0, 今早: 0, 今晚: 0, 昨天: -1, 昨早: -1, 昨晚: -1, 昨夜: -1, 前天: -2, 前晚: -2, 大前天: -3, 明天: 1, 明早: 1, 明晚: 1, 后天: 2, 大后天: 3
}
const WEEKS: Record<string, number> = { 上上: -2, 上: -1, 这: 0, 本: 0, 下: 1, 下下: 2 }
const WEEKDAY = /^(上上|下下|上|下|这|本)?个?(?:周|星期|礼拜)([一二三四五六日天])$/
const DATE = /^(?:(\d{4})年)?(?:(\d{1,2})月)?(\d{1,2})[日号]$/
const FAR = 12

/** The day a word means, counted from `today`, the day it was said on: 「昨天」, 「上周五」, 「12月3日」, 「3号」, or one in full. A bare
 *  「周五」 or 「3号」 is the last one there was, today counted; with `ahead` the next one. Null when it is no such word. */
export function dayNamed(text: string, today: string, ahead = false): string | null {
  const word = text.replace(/\s+/g, '')
  if (Object.hasOwn(DAYS_NAMED, word)) {
    return daysAfter(today, DAYS_NAMED[word]!)
  }
  const [, week, weekday] = WEEKDAY.exec(word) ?? []
  if (weekday) {
    const day = daysAfter(weekOf(today), '一二三四五六日'.indexOf(weekday === '天' ? '日' : weekday) + 7 * (week ? WEEKS[week]! : 0))
    return week || day === today || day > today === ahead ? day : daysAfter(day, ahead ? 7 : -7)
  }
  const [, year, month, date] = DATE.exec(word) ?? []
  if (!date) {
    return isDay(word) ? word : null
  }
  const [thisYear, thisMonth] = parts(today)
  const step = ahead ? 1 : -1
  for (let back = 0; back <= FAR; back += 1) {
    // Without a month, month by month; with one, year by year: not every month has a 31st, nor every year a 29 February.
    const at = month ? new Date(Date.UTC(Number(year ?? thisYear + step * back), Number(month) - 1, 1)) : new Date(Date.UTC(thisYear, thisMonth - 1 + step * back, 1))
    const day = `${written(at).slice(0, 7)}-${two(Number(date))}`
    if (isDay(day) && (year || (ahead ? day >= today : day <= today))) {
      return Number(month ?? 1) >= 1 && Number(month ?? 1) <= 12 ? day : null
    }
  }
  return null
}

/** 「这个月」, 「上周」, 「最近7天」, 「2026-12」, 「2026-12-01~2026-12-15」; null when it is none of them. */
export function spanNamed(text: string, today: string): DaySpan | null {
  const word = text.trim().replace(/个?(?:星期|礼拜|周)$/, '周').replace(/^本(?=[周月年])/, '这').replace(/^([这上])月/, '$1个月')
  const week = weekOf(today)
  const year = Number(today.slice(0, 4))
  const day = dayNamed(word, today)
  if (day) {
    return { from: day, to: day, label: word }
  }
  const [, last] = /^最近\s*(\d{1,4})\s*天$/.exec(word) ?? []
  const [, only, month] = /^(\d{4})(?:-(0[1-9]|1[0-2]))?$/.exec(word) ?? []
  const [, first, end] = /^(\S+?)\s*(?:~|到|至)\s*(\S+)$/.exec(word) ?? []
  switch (word) {
    case '全部':
      return { from: null, to: null, label: '一共' }
    case '这周':
      return spanOf('week', today)
    case '上周':
      return { from: daysAfter(week, -7), to: daysAfter(week, -1), label: '上周' }
    case '这个月':
      return spanOf('month', today)
    case '上个月':
      return monthSpan(monthBefore(today), '上个月')
    case '今年':
    case '这年':
      return { from: `${year}-01-01`, to: `${year}-12-31`, label: '今年' }
    case '去年':
      return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31`, label: '去年' }
  }
  if (last && Number(last) > 0) {
    return { from: daysAfter(today, 1 - Number(last)), to: today, label: `最近 ${Number(last)} 天` }
  }
  if (only) {
    return month ? monthSpan(`${only}-${month}`, `${only}年${Number(month)}月`) : { from: `${only}-01-01`, to: `${only}-12-31`, label: `${only}年` }
  }
  if (first && end) {
    const [from, to] = [dayNamed(first, today), dayNamed(end, today)]
    return from && to && from <= to ? { from, to, label: `${from} 到 ${to}` } : null
  }
  return null
}

export const inSpan = (day: string, { from, to }: Pick<DaySpan, 'from' | 'to'>): boolean => (from === null || day >= from) && (to === null || day <= to)
