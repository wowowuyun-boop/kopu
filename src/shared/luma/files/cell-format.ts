// A number in a table as Excel would write it: dates, percentages, money, and formats people make themselves.
const BUILT_IN: Record<number, string> = {
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00',
  5: '¥#,##0;¥-#,##0', 6: '¥#,##0;[Red]¥-#,##0', 7: '¥#,##0.00;¥-#,##0.00', 8: '¥#,##0.00;[Red]¥-#,##0.00',
  9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??',
  14: 'yyyy/m/d', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy/m/d h:mm',
  // What a Chinese Excel means by these numbers.
  27: 'yyyy"年"m"月"', 28: 'm"月"d"日"', 29: 'm"月"d"日"', 30: 'm-d-yy', 31: 'yyyy"年"m"月"d"日"', 32: 'h"时"mm"分"', 33: 'h"时"mm"分"ss"秒"',
  34: '上午/下午h"时"mm"分"', 35: '上午/下午h"时"mm"分"ss"秒"', 36: 'yyyy"年"m"月"',
  37: '#,##0;-#,##0', 38: '#,##0;[Red]-#,##0', 39: '#,##0.00;-#,##0.00', 40: '#,##0.00;[Red]-#,##0.00',
  41: '#,##0;-#,##0;"-"', 42: '¥#,##0;¥-#,##0;¥"-"', 43: '#,##0.00;-#,##0.00;"-"', 44: '¥#,##0.00;¥-#,##0.00;¥"-"',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
  50: 'yyyy"年"m"月"', 51: 'm"月"d"日"', 52: 'yyyy"年"m"月"', 53: 'm"月"d"日"', 54: 'm"月"d"日"', 55: '上午/下午h"时"mm"分"', 56: '上午/下午h"时"mm"分"ss"秒"', 57: 'yyyy"年"m"月"', 58: 'm"月"d"日"'
}
export const builtInFormat = (id: number): string => BUILT_IN[id] ?? 'General'

type Part =
  | { is: 'words'; text: string }
  /** y m d h s a e, or minutes as `n`; how many of them. */
  | { is: 'date'; sign: string; many: number }
  /** Hours, minutes or seconds that go on past a day. */
  | { is: 'whole'; sign: string; many: number }
  | { is: 'half'; words: readonly [string, string] }
  | { is: 'digit'; sign: '0' | '#' | '?' }
  | { is: 'dot' | 'comma' | 'percent' | 'text' | 'general' | 'slash' }
  | { is: 'power'; plus: boolean }
type Section = { parts: Part[]; test: ((value: number) => boolean) | null; color: string | null; chinese: boolean; date: boolean }

const COLORS: Record<string, string> = {
  red: '#d03028', blue: '#1f5fbf', green: '#1c8a4a', yellow: '#a87a00', magenta: '#b0379c', cyan: '#1590a5', 红色: '#d03028', 蓝色: '#1f5fbf', 绿色: '#1c8a4a'
}

function sectionOf(code: string): Section {
  const section: Section = { parts: [], test: null, color: null, chinese: false, date: false }
  const { parts } = section
  const say = (text: string): void => {
    const last = parts.at(-1)
    if (last?.is === 'words') {
      last.text += text
    } else {
      parts.push({ is: 'words', text })
    }
  }
  for (let at = 0; at < code.length; ) {
    const sign = code[at]!
    const rest = code.slice(at)
    if (sign === '"') {
      const end = code.indexOf('"', at + 1)
      say(code.slice(at + 1, end < 0 ? undefined : end))
      at = end < 0 ? code.length : end + 1
    } else if (sign === '\\' || sign === '!') {
      say(code[at + 1] ?? '')
      at += 2
    } else if (sign === '_') {
      say(' ')
      at += 2
    } else if (sign === '*') {
      at += 2
    } else if (sign === '[') {
      const end = code.indexOf(']', at)
      const inside = code.slice(at + 1, end < 0 ? undefined : end)
      at = end < 0 ? code.length : end + 1
      const whole = /^(h+|m+|s+)$/i.exec(inside)
      const test = /^(<=|>=|<>|<|>|=)\s*(-?[\d.]+)$/.exec(inside)
      if (whole) {
        parts.push({ is: 'whole', sign: inside[0]!.toLowerCase(), many: inside.length })
        section.date = true
      } else if (test) {
        const than = Number(test[2])
        const by = test[1]!
        section.test = (value) => (by === '<' ? value < than : by === '>' ? value > than : by === '<=' ? value <= than : by === '>=' ? value >= than : by === '=' ? value === than : value !== than)
      } else if (inside.startsWith('$')) {
        const cut = inside.lastIndexOf('-')
        say(cut < 0 ? inside.slice(1) : inside.slice(1, cut))
        section.chinese ||= /804$/.test(inside)
      } else {
        section.color ??= COLORS[inside.toLowerCase()] ?? null
      }
    } else if (/^(?:AM\/PM|A\/P|上午\/下午)/i.test(rest)) {
      const [found] = /^(?:AM\/PM|A\/P|上午\/下午)/i.exec(rest)!
      const [before, after] = found.split('/')
      parts.push({ is: 'half', words: [before!, after!] })
      section.date = true
      at += found.length
    } else if (/^General/i.test(rest)) {
      parts.push({ is: 'general' })
      at += 7
    } else if (/^E[+-]/i.test(rest) && parts.some(({ is }) => is === 'digit')) {
      parts.push({ is: 'power', plus: code[at + 1] === '+' })
      at += 2
    } else if (/[ymdhsaeg]/i.test(sign)) {
      const many = new RegExp(`^${sign}+`, 'i').exec(rest)![0].length
      const kind = sign.toLowerCase()
      if (kind === 'a' && many < 3) {
        say(rest.slice(0, many))
      } else if (kind !== 'g') {
        parts.push({ is: 'date', sign: kind, many })
        section.date = true
      }
      at += many
    } else {
      if (sign === '0' || sign === '#' || sign === '?') {
        parts.push({ is: 'digit', sign })
      } else {
        const known = { '.': 'dot', ',': 'comma', '%': 'percent', '@': 'text', '/': 'slash' } as const
        const is = Reflect.get(known, sign) as (typeof known)[keyof typeof known] | undefined
        if (is) {
          parts.push({ is })
        } else {
          say(sign)
        }
      }
      at += 1
    }
  }
  // `m` beside hours or seconds is minutes.
  const dates = parts.filter((part) => part.is === 'date' || part.is === 'whole')
  dates.forEach((part, at) => {
    if (part.is === 'date' && part.sign === 'm' && part.many < 3 && (dates[at - 1]?.sign === 'h' || dates[at + 1]?.sign === 's')) {
      part.sign = 'n'
    }
  })
  return section
}

const known = new Map<string, Section[]>()
function sectionsOf(code: string): Section[] {
  const had = known.get(code)
  if (had) {
    return had
  }
  const texts: string[] = ['']
  for (let at = 0, quoted = false; at < code.length; at += 1) {
    const sign = code[at]!
    if (sign === '\\' && !quoted) {
      texts[texts.length - 1] += sign + (code[at + 1] ?? '')
      at += 1
    } else if (sign === ';' && !quoted) {
      texts.push('')
    } else {
      quoted = sign === '"' ? !quoted : quoted
      texts[texts.length - 1] += sign
    }
  }
  const sections = texts.slice(0, 4).map(sectionOf)
  if (known.size > 2_000) {
    known.clear()
  }
  known.set(code, sections)
  return sections
}

/** As Excel shows a number nobody formatted: about eleven signs. */
export function generalNumber(value: number): string {
  const size = Math.abs(value)
  if (value === 0) {
    return '0'
  }
  if (size >= 1e11 || size < 1e-9) {
    return value.toExponential(5).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'E$10$2').replace('e', 'E')
  }
  const whole = String(Math.trunc(size)).length
  return String(Number(value.toFixed(Math.max(0, 10 - whole))))
}

const DAY_SECONDS = 86_400
/** A day's number in either calendar as year, month, day and weekday. */
function dayOf(days: number, from1904: boolean): { year: number; month: number; day: number; week: number } {
  const serial = days + (from1904 ? 1_462 : 0)
  // Excel's 1900 has a 29 February that never was.
  if (serial === 60) {
    return { year: 1900, month: 2, day: 29, week: 3 }
  }
  if (serial === 0) {
    return { year: 1900, month: 1, day: 0, week: 6 }
  }
  const date = new Date(Date.UTC(1899, 11, 30) + (serial < 60 ? serial + 1 : serial) * DAY_SECONDS * 1000)
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), week: serial < 60 ? (serial + 6) % 7 : date.getUTCDay() }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const two = (value: number, many: number): string => String(value).padStart(Math.min(many, 2), '0')

function dateText({ parts, chinese }: Section, value: number, from1904: boolean): string {
  const last = from1904 ? 2_957_003 : 2_958_465
  if (value < 0 || value >= last + 1) {
    return '#####'
  }
  let parting = 0
  parts.forEach((part, at) => {
    if (part.is === 'dot' && at > 0 && parts[at + 1]?.is === 'digit') {
      while (parts[at + 1 + parting]?.is === 'digit') {
        parting += 1
      }
    }
  })
  const unit = 10 ** Math.min(parting, 3)
  const ticks = Math.round(value * DAY_SECONDS * unit)
  const seconds = Math.floor(ticks / unit)
  const days = Math.floor(seconds / DAY_SECONDS)
  const { year, month, day, week } = dayOf(days, from1904)
  const hour = Math.floor(seconds / 3600) % 24
  const minute = Math.floor(seconds / 60) % 60
  const half = parts.some(({ is }) => is === 'half')
  let text = ''
  for (let at = 0; at < parts.length; at += 1) {
    const part = parts[at]!
    if (part.is === 'words') {
      text += part.text
    } else if (part.is === 'half') {
      text += part.words[hour < 12 ? 0 : 1]
    } else if (part.is === 'whole') {
      const all = part.sign === 'h' ? Math.floor(seconds / 3600) : part.sign === 'm' ? Math.floor(seconds / 60) : seconds
      text += String(all).padStart(part.many, '0')
    } else if (part.is === 'dot') {
      text += '.'
      if (parts[at + 1]?.is === 'digit') {
        text += String(ticks % unit).padStart(Math.log10(unit), '0')
        while (parts[at + 1]?.is === 'digit') {
          at += 1
        }
      }
    } else if (part.is === 'slash') {
      text += '/'
    } else if (part.is === 'comma') {
      text += ','
    } else if (part.is === 'digit') {
      text += part.sign === '0' ? '0' : ''
    } else if (part.is === 'date') {
      const { sign, many } = part
      if (sign === 'y' || sign === 'e') {
        text += sign === 'y' && many < 3 ? two(year % 100, 2) : String(year)
      } else if (sign === 'm') {
        text += many < 3 ? two(month, many) : many === 3 ? MONTHS[month - 1]!.slice(0, 3) : many === 4 ? MONTHS[month - 1]! : MONTHS[month - 1]![0]!
      } else if (sign === 'd') {
        text += many < 3 ? two(day, many) : chinese ? `${many === 3 ? '周' : '星期'}${'日一二三四五六'[week]}` : many === 3 ? WEEK[week]!.slice(0, 3) : WEEK[week]!
      } else if (sign === 'a') {
        text += `${many === 3 ? '' : '星期'}${'日一二三四五六'[week]}`
      } else if (sign === 'h') {
        text += two(half ? hour % 12 || 12 : hour, many)
      } else {
        text += two(sign === 'n' ? minute : seconds % 60, many)
      }
    }
  }
  return text
}

/** `1/3` near a value, with a denominator of so many digits. */
function fraction(value: number, digits: number): [number, number] {
  const most = 10 ** Math.min(digits, 3) - 1
  let best: [number, number] = [Math.round(value), 1]
  for (let under = 2; under <= most; under += 1) {
    const over = Math.round(value * under)
    if (Math.abs(over / under - value) < Math.abs(best[0] / best[1] - value) - 1e-12) {
      best = [over, under]
    }
  }
  return best
}

const rounded = (value: number, places: number): string => {
  const [head, power = '0'] = value.toPrecision(15).split('e')
  // Half a cent goes up, as people expect: 1.005 is 1.01.
  const shifted = Math.round(Number(`${head}e${Number(power) + places}`))
  return shifted < 1e15 ? Number(`${shifted}e-${places}`).toFixed(places) : value.toFixed(places)
}

function numberText({ parts }: Section, value: number): string {
  const slash = parts.findIndex(({ is }) => is === 'slash')
  if (slash > 0 && parts[slash + 1]?.is === 'digit') {
    const under = parts.slice(slash + 1).filter(({ is }) => is === 'digit').length
    const mixed = parts.slice(0, slash).some((part, at) => part.is === 'words' && /\s/.test(part.text) && parts[at - 1]?.is === 'digit')
    const whole = mixed ? Math.floor(value) : 0
    const [over, below] = fraction(value - whole, under)
    return over === 0 ? String(whole) : over === below ? String(whole + 1) : `${whole ? `${whole} ` : ''}${over}/${below}`
  }
  const digits = parts.flatMap((part, at) => (part.is === 'digit' ? [at] : []))
  if (digits.length === 0) {
    return parts.map((part) => (part.is === 'words' ? part.text : part.is === 'general' ? generalNumber(value) : part.is === 'percent' ? '%' : part.is === 'dot' ? '.' : part.is === 'comma' ? ',' : '')).join('')
  }
  let shown = value * 100 ** parts.filter(({ is }) => is === 'percent').length
  const power = parts.findIndex(({ is }) => is === 'power')
  const end = power < 0 ? parts.length : power
  const dot = parts.findIndex(({ is }, at) => is === 'dot' && at < end)
  const wholeEnd = dot < 0 ? end : dot
  const lastDigit = digits.findLast((at) => at < end) ?? 0
  let thousands = false
  parts.forEach(({ is }, at) => {
    if (is === 'comma') {
      if (at < lastDigit && digits[0]! < at) {
        thousands = true
      } else if (at > lastDigit && at < end) {
        shown /= 1_000
      }
    }
  })
  const before = digits.filter((at) => at < wholeEnd)
  const after = digits.filter((at) => at > wholeEnd && at < end)
  let exponent = 0
  if (power >= 0 && shown !== 0) {
    const step = Math.max(1, before.length)
    exponent = Math.floor(Math.log10(shown))
    exponent = step > 1 ? Math.floor(exponent / step) * step : exponent
    shown /= 10 ** exponent
    if (Number(rounded(shown, after.length)) >= 10 ** step) {
      shown /= 10 ** step
      exponent += step
    }
  }
  const [whole = '0', part = ''] = rounded(shown, after.length).split('.')
  const signs = [...(whole === '0' ? '' : whole)]
  const out = Array.from(parts, () => '')
  // The whole part fills its places from the right; what is left over goes before the first.
  let filled = 0
  for (const at of before.toReversed()) {
    const sign = signs.pop()
    const mark = parts[at] as Extract<Part, { is: 'digit' }>
    const digit = sign ?? (mark.sign === '0' ? '0' : mark.sign === '?' ? ' ' : '')
    const first = at === before[0]
    const all = first ? [...signs.splice(0), digit].filter(Boolean) : [digit].filter(Boolean)
    for (const one of all.toReversed()) {
      out[at] = one + (thousands && filled > 0 && filled % 3 === 0 && one !== ' ' ? ',' : '') + out[at]
      filled += 1
    }
  }
  let keep = part.length
  while (keep > 0 && part[keep - 1] === '0' && (parts[after[keep - 1]!] as Extract<Part, { is: 'digit' }>).sign !== '0') {
    keep -= 1
  }
  after.forEach((at, place) => {
    out[at] = place < keep ? part[place]! : (parts[at] as Extract<Part, { is: 'digit' }>).sign === '?' ? ' ' : ''
  })
  parts.forEach((one, at) => {
    if (one.is === 'words') {
      out[at] = one.text
    } else if (one.is === 'dot') {
      out[at] = '.'
    } else if (one.is === 'percent') {
      out[at] = '%'
    } else if (one.is === 'power') {
      out[at] = `E${exponent < 0 ? '-' : one.plus ? '+' : ''}${String(Math.abs(exponent)).padStart(digits.filter((digit) => digit > at).length, '0')}`
    } else if (one.is === 'digit' && at > end) {
      out[at] = ''
    }
  })
  return out.join('')
}

export type CellWords = { text: string; color?: string }

/** `from1904`: the file counts days from 1904, as old Macs did. */
export function formatNumber(value: number, code: string, from1904 = false): CellWords {
  if (!Number.isFinite(value)) {
    return { text: String(value) }
  }
  if (!code || /^general$/i.test(code)) {
    return { text: generalNumber(value) }
  }
  const sections = sectionsOf(code)
  const numbers = sections.length === 4 ? sections.slice(0, 3) : sections
  const tested = numbers.some(({ test }) => test)
  const at = tested
    ? Math.max(0, numbers.findIndex(({ test }) => !test || test(value)))
    : numbers.length === 1 || value > 0
      ? 0
      : value < 0
        ? 1
        : numbers.length > 2 ? 2 : 0
  const section = numbers[at]!
  const color = section.color ? { color: section.color } : {}
  if (section.date) {
    return { text: dateText(section, value, from1904), ...color }
  }
  // The second kind says itself how a minus is written.
  const minus = value < 0 && (at === 0 || (tested && !numbers[1]?.test && at !== 1))
  const text = numberText(section, Math.abs(value)).trim()
  return { text: minus && /[1-9]/.test(text) ? `-${text}` : text, ...color }
}

/** Words in a cell whose format says something around them. */
export function formatWords(text: string, code: string): string {
  const sections = code.includes('@') ? sectionsOf(code) : []
  const section = sections.length === 4 ? sections[3] : sections.find(({ parts }) => parts.some(({ is }) => is === 'text'))
  return section ? section.parts.map((part) => (part.is === 'text' ? text : part.is === 'words' ? part.text : '')).join('').trim() || text : text
}
