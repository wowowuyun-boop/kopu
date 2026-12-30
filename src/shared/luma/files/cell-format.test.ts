import { expect, it } from 'vitest'
import { builtInFormat, formatNumber, formatWords, generalNumber } from './cell-format'

const say = (value: number, code: string, from1904 = false): string => formatNumber(value, code, from1904).text

it('writes days as the table does, in both calendars', () => {
  expect(say(46377, builtInFormat(14))).toBe('2026/12/21')
  expect(say(46377, 'yyyy"年"m"月"d"日"')).toBe('2026年12月21日')
  expect(say(46377, 'yyyy\\-mm\\-dd;@')).toBe('2026-12-21')
  expect(say(46377, '[$-804]yyyy/m/d dddd')).toBe('2026/12/21 星期一')
  expect(say(46377, 'm/d aaa')).toBe('12/21 一')
  expect(say(46377, 'd-mmm-yy')).toBe('21-Dec-26')
  // The same day, counted from 1904.
  expect(say(44915, 'yyyy/m/d', true)).toBe('2026/12/21')
  expect([say(1, 'yyyy/m/d'), say(59, 'yyyy/m/d'), say(60, 'yyyy/m/d'), say(61, 'yyyy/m/d')]).toEqual(['1900/1/1', '1900/2/28', '1900/2/29', '1900/3/1'])
})

it('writes the time of day, and hours past a day', () => {
  expect(say(46377.75, 'yyyy/m/d h:mm')).toBe('2026/12/21 18:00')
  expect(say(0.5625, '上午/下午h"时"mm"分"')).toBe('下午1时30分')
  expect(say(0.0211, 'h:mm:ss AM/PM')).toBe('12:30:23 AM')
  expect(say(1.5, '[h]:mm:ss')).toBe('36:00:00')
  expect(say(0.000728, 'mm:ss.0')).toBe('01:02.9')
  expect(say(-1, 'yyyy/m/d')).toBe('#####')
})

it('writes percentages, money and thousands', () => {
  expect(say(0.256, '0%')).toBe('26%')
  expect(say(0.2561, '0.00%')).toBe('25.61%')
  expect(say(1234567.891, '#,##0.00')).toBe('1,234,567.89')
  expect(say(-1234.5, '"¥"#,##0.00;[Red]\\-"¥"#,##0.00')).toBe('-¥1,234.50')
  expect(formatNumber(-5, '0;[Red]-0').color).toBeDefined()
  expect(say(1234.5, '_ [$¥-804]* #,##0.00_ ;_ [$¥-804]* -#,##0.00_ ;_ [$¥-804]* "-"??_ ;_ @_ ')).toBe('¥1,234.50')
  expect(say(0, '_ ¥* #,##0.00_ ;_ ¥* -#,##0.00_ ;_ ¥* "-"??_ ;_ @_ ')).toBe('¥-')
  expect(say(1234567, '#,##0,"千"')).toBe('1,235千')
  expect(say(1.005, '0.00')).toBe('1.01')
  expect(say(-0.001, '0.00')).toBe('0.00')
  expect(say(0.5, '#.##')).toBe('.5')
})

it('follows formats people make themselves', () => {
  expect(say(13800001234, '000-0000-0000')).toBe('138-0000-1234')
  expect(say(7, '"第"0"名"')).toBe('第7名')
  expect(say(85, '[>=60]"及格";"不及格"')).toBe('及格')
  expect(say(40, '[>=60]"及格";"不及格"')).toBe('不及格')
  expect(say(1.5, '# ?/?')).toBe('1 1/2')
  expect(say(12345, '0.00E+00')).toBe('1.23E+04')
  expect(formatWords('张三', '"姓名："@')).toBe('姓名：张三')
})

it('writes a number nobody formatted as Excel would', () => {
  expect([0.1 + 0.2, 3000, 1 / 3, 123456789012, -2.5].map(generalNumber)).toEqual(['0.3', '3000', '0.333333333', '1.23457E+11', '-2.5'])
})
