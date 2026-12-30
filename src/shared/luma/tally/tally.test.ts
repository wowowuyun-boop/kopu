import { describe, expect, it } from 'vitest'
import { dayAt, dayNamed, daysAfter, isDay, spanNamed, spanOf, weekOf } from './days'
import { addUp, average, compare, minus, numberText, plainNumber } from './numbers'
import { groupUp, limitNow, opensNow, pickEntries, sumUp } from './sums'
import type { TallyEntry, TallyHow, TallyMatter } from './tally-contract'

describe('numbers', () => {
  it('takes only what is plainly one', () => {
    expect(['28', '028', '28.50', '-3', '0.0', '-0', '999999999999.9999'].map(plainNumber)).toEqual(['28', '28', '28.5', '-3', '0', '0', '999999999999.9999'])
    expect(['', ' 28', '1,200', '1.2.3', '28元', '约28', '1e3', '.5', '5.', '1.23456', '1234567890123', '２８', 'NaN', '28-30'].map(plainNumber)).toEqual(Array(14).fill(null))
  })
  it('adds without a rounding error', () => {
    expect(addUp(['0.1', '0.2'])).toBe('0.3')
    expect(addUp(Array(1_000).fill('0.01'))).toBe('10')
    expect(addUp(['999999999999.9999', '0.0001'])).toBe('1000000000000')
    expect(addUp(['30', '-50.5'])).toBe('-20.5')
    expect(addUp(['-0.5', '0.5'])).toBe('0')
    expect(addUp([])).toBe('0')
    expect(minus('62.5', '62.8')).toBe('-0.3')
    expect(compare('9', '10')).toBe(-1)
  })
  it('averages to two places, halves away from zero', () => {
    expect([average(['1', '2']), average(['1', '1', '2']), average(['0.01', '0.02']), average(['-0.01', '-0.02']), average([])]).toEqual(['1.5', '1.33', '0.02', '-0.02', null])
  })
  it('is read with commas', () => expect(['1234567.5', '-1200', '999'].map(numberText)).toEqual(['1,234,567.5', '-1,200', '999']))
})

describe('days', () => {
  it('knows the calendar over month and year ends and leap years', () => {
    expect(['2026-02-28', '2028-02-29', '2026-02-29', '2026-13-01', '2026-12-32', '2026-1-1', '1999-12-31'].map(isDay)).toEqual([true, true, false, false, false, false, false])
    expect(daysAfter('2026-12-31', 1)).toBe('2027-01-01')
    expect(daysAfter('2028-03-01', -1)).toBe('2028-02-29')
    // 2027-01-01 is a Friday: its week began in the old year.
    expect(weekOf('2027-01-01')).toBe('2026-12-28')
    expect(weekOf('2026-12-27')).toBe('2026-12-21')
  })
  it('reads a span, both ends counted', () => {
    const span = (text: string, today = '2027-01-01') => {
      const found = spanNamed(text, today)
      return found && [found.from, found.to]
    }
    expect(span('这周')).toEqual(['2026-12-28', '2027-01-03'])
    expect(span('本星期')).toEqual(['2026-12-28', '2027-01-03'])
    expect(span('上周')).toEqual(['2026-12-21', '2026-12-27'])
    expect(span('上个月')).toEqual(['2026-12-01', '2026-12-31'])
    expect(span('上个月', '2028-03-31')).toEqual(['2028-02-01', '2028-02-29'])
    expect(span('本月')).toEqual(['2027-01-01', '2027-01-31'])
    expect(span('去年')).toEqual(['2026-01-01', '2026-12-31'])
    expect(span('最近7天')).toEqual(['2026-12-26', '2027-01-01'])
    expect(span('2026-02')).toEqual(['2026-02-01', '2026-02-28'])
    expect(span('2026-12-30~昨天')).toEqual(['2026-12-30', '2026-12-31'])
    expect(span('前天')).toEqual(['2026-12-30', '2026-12-30'])
    expect(span('全部')).toEqual([null, null])
    expect(['随便', '2026-13', '2026-02-30', '2026-12-31~2026-12-01', '最近0天', ''].map((text) => span(text))).toEqual(Array(6).fill(null))
    expect(dayNamed('2026-02-30', '2027-01-01')).toBeNull()
  })
  it('works out the day a word means from the day it was said', () => {
    // 2027-01-01 is a Friday.
    const days = (today: string, words: string[], ahead = false) => words.map((word) => dayNamed(word, today, ahead))
    expect(days('2027-01-01', ['昨天', '昨晚', '前天', '大前天', '上周五', '上上周五', '这周日', '上个星期天', '本周一'])).toEqual(['2026-12-31', '2026-12-31', '2026-12-30', '2026-12-29', '2026-12-25', '2026-12-18', '2027-01-03', '2026-12-27', '2026-12-28'])
    // Sunday still belongs to the week that began on Monday.
    expect(days('2026-12-27', ['上周五', '这周五', '周五', '周一'])).toEqual(['2026-12-18', '2026-12-25', '2026-12-25', '2026-12-21'])
    // Bare: the last one there was, or the next for a thing still to do; today is both.
    expect([days('2027-01-01', ['周五', '周三', '周六']), days('2027-01-01', ['周五', '周三', '周六'], true)]).toEqual([['2027-01-01', '2026-12-30', '2026-12-26'], ['2027-01-01', '2027-01-06', '2027-01-02']])
    expect(days('2027-01-01', ['12月31日', '12 月 31 号', '31号', '1号', '2026年2月3日'])).toEqual(['2026-12-31', '2026-12-31', '2026-12-31', '2027-01-01', '2026-02-03'])
    expect(days('2027-03-01', ['31号', '28号', '2月29日'])).toEqual(['2027-01-31', '2027-02-28', '2024-02-29'])
    expect(days('2026-12-31', ['1号', '31号', '1月2日'], true)).toEqual(['2027-01-01', '2026-12-31', '2027-01-02'])
    expect(days('2027-01-01', ['32号', '13月1日', '0号', '2026年2月30日', '周八', '那天'])).toEqual(Array(6).fill(null))
  })
  it('goes by the clock of this computer', () => {
    const before = process.env.TZ
    // 2026-12-31 23:30 in Tokyo.
    const at = Date.UTC(2026, 11, 31, 14, 30)
    try {
      process.env.TZ = 'Asia/Tokyo'
      expect([dayAt(at), dayAt(at + 30 * 60_000)]).toEqual(['2026-12-31', '2027-01-01'])
      process.env.TZ = 'Asia/Shanghai'
      expect(dayAt(at + 30 * 60_000)).toBe('2026-12-31')
      process.env.TZ = 'America/New_York'
      expect(dayAt(at)).toBe('2026-12-31')
      // The day clocks go forward has 23 hours, and is still one day.
      expect([daysAfter('2026-03-07', 1), daysAfter('2026-03-08', 1), weekOf('2026-03-08')]).toEqual(['2026-03-08', '2026-03-09', '2026-03-02'])
    } finally {
      if (before === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = before
      }
    }
  })
})

const by = { said: '', day: '2026-12-26', at: 1, sessionId: 's' }
const entry = (id: number, day: string, num: string | null, kind: string | null = null, more: Partial<TallyEntry> = {}): TallyEntry => ({ id: `T${id}`, name: `第${id}`, num, kind, day, done: null, source: by, gone: null, was: [], ...more })
const matter = (how: TallyHow, entries: TallyEntry[], more: Partial<TallyMatter> = {}): TallyMatter => ({ id: 'M1', botId: 'a', name: '记账', how, unit: '元', limit: null, madeAt: 1, openedAt: null, closedAt: null, entries, ...more })

describe('sums', () => {
  const spent = matter('sum', [
    entry(1, '2026-12-31', '28.1', '办公'),
    entry(2, '2027-01-01', '35.2', '交通'),
    entry(3, '2026-12-27', '10', '办公'),
    entry(4, '2027-01-01', '99', '办公', { gone: by }),
    entry(5, '2027-01-02', '0.7')
  ])
  it('counts what stands, on its own day', () => {
    expect(sumUp(spent, pickEntries(spent)).total).toBe('74')
    expect(sumUp(spent, pickEntries(spent, { span: spanOf('month', '2027-01-01') }))).toMatchObject({ total: '35.9', count: 2 })
    expect(sumUp(spent, pickEntries(spent, { span: spanOf('week', '2027-01-01') })).total).toBe('64')
    expect(sumUp(spent, pickEntries(spent, { kind: '办公' })).total).toBe('38.1')
    expect(sumUp(spent, [])).toMatchObject({ total: '0', count: 0 })
  })
  it('groups by day, week, month and kind', () => {
    const groups = (how: 'day' | 'week' | 'month' | 'kind') => groupUp(spent, pickEntries(spent), how).map(({ key, sum }) => [key, sum.total])
    expect(groups('week')).toEqual([['2026-12-21', '10'], ['2026-12-28', '64']])
    expect(groups('month')).toEqual([['2026-12', '38.1'], ['2027-01', '35.9']])
    expect(groups('kind')).toEqual([['办公', '38.1'], ['交通', '35.2'], ['', '0.7']])
    expect(groups('day')).toHaveLength(4)
  })
  it('takes the newest weight, not the last one written down', () => {
    const weight = matter('latest', [entry(1, '2026-12-01', '63'), entry(2, '2026-12-20', '62.4'), entry(3, '2026-12-10', '62.8')])
    expect(sumUp(weight, pickEntries(weight))).toEqual({ count: 3, total: null, latest: { num: '62.4', day: '2026-12-20' }, change: '-0.6', least: '62.4', most: '63', average: '62.73', done: null })
  })
  it('counts words and ticks', () => {
    expect(sumUp(matter('count', []), [entry(1, '2026-12-01', null), entry(2, '2026-12-01', null)])).toMatchObject({ count: 2, total: null, done: null })
    expect(sumUp(matter('tick', []), [entry(1, '2026-12-01', null), entry(2, '2026-12-01', null, null, { done: '2026-12-02' })])).toMatchObject({ count: 2, done: 1 })
  })
  it('says what is left of a limit, and by how much it is over', () => {
    const with_ = (num: string) => limitNow({ ...spent, limit: { num, per: 'month', source: by } }, '2027-01-05')
    expect(with_('100')).toMatchObject({ used: '35.9', left: '64.1' })
    expect(with_('30')).toMatchObject({ left: '-5.9' })
    expect(limitNow(spent, '2027-01-05')).toBeNull()
  })
  it('opens at the third that stands, once, and never after it was closed', () => {
    const three = [1, 2, 3].map((id) => entry(id, '2026-12-01', '1'))
    expect(opensNow(matter('sum', three.slice(0, 2)))).toBe(false)
    expect(opensNow(matter('sum', [...three.slice(0, 2), entry(3, '2026-12-01', '1', null, { gone: by })]))).toBe(false)
    expect(opensNow(matter('sum', three))).toBe(true)
    expect(opensNow(matter('sum', three, { openedAt: 1 }))).toBe(false)
    expect(opensNow(matter('sum', three, { closedAt: 1 }))).toBe(false)
  })
})
