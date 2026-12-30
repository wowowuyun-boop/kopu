// What the owner's own sentence says for itself, so an entry a Bot makes up, reads on a page or puts on the wrong day is
// refused rather than kept.
import { dayNamed } from '../../shared/luma/tally/days'
import { plainNumber } from '../../shared/luma/tally/numbers'
import { agrees, sharedPart } from './luma-words'

const DIGITS: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
const STEPS: Record<string, number> = { 十: 10, 百: 100, 千: 1_000 }

/** 「二十八」, 「两百五」 (250), 「一千零五」, 「三万五」 (35000); null when it is no such number. */
function spokenWhole(text: string): number | null {
  let all = 0
  let part = 0
  let digit: number | null = null
  let step = 10
  let zero = false
  for (const char of text) {
    if (Object.hasOwn(DIGITS, char)) {
      if (DIGITS[char] === 0) {
        zero = true
      } else if (digit !== null) {
        return null
      } else {
        digit = DIGITS[char]!
      }
    } else if (char === '万') {
      all = (all + part + (digit ?? 0)) * 10_000
      ;[part, digit, step, zero] = [0, null, 10_000, false]
    } else {
      step = STEPS[char]!
      part += (digit ?? 1) * step
      ;[digit, zero] = [null, false]
    }
  }
  // The last digit after 「百」 and up stands for the next step down.
  return all + part + (digit ?? 0) * (zero || step <= 10 ? 1 : step / 10)
}

const SPOKEN = '[零〇一二两三四五六七八九十百千万]+'
const TIMES: Record<string, number> = { 百: 100, 千: 1_000, k: 1_000, 万: 10_000, w: 10_000 }

/** Every number the words can be read as, digits or Chinese, each written plainly. */
export function numbersSaid(words: string): Set<string> {
  const text = words.normalize('NFKC').toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
  const found = new Set<string>()
  const add = (value: number): void => {
    const plain = plainNumber(String(Math.round(value * 10_000) / 10_000))
    if (plain !== null) {
      found.add(plain)
    }
  }
  const pieces = [
    ...[...text.matchAll(/\d+(?:\.\d+)?/g)].map((match) => ({ value: Number(match[0]), rest: text.slice(match.index + match[0].length) })),
    ...[...text.matchAll(new RegExp(SPOKEN, 'g'))].flatMap((match) => {
      const value = spokenWhole(match[0])
      return value === null ? [] : [{ value, rest: text.slice(match.index + match[0].length) }]
    })
  ]
  for (const { value, rest } of pieces) {
    add(value)
    const times = TIMES[rest.trimStart()[0] ?? '']
    if (times) {
      add(value * times)
    }
    // 「28块5」, 「三块二毛五」, 「一点五」, 「一斤半」, 「5毛」
    const [, , tenth, cent] = /^\s*(块|元|点)\s*([\d零一二两三四五六七八九])(?:毛|角)?([\d一二两三四五六七八九])?(?![\d十百千万])/.exec(rest) ?? []
    const digit = (char: string): number => DIGITS[char] ?? Number(char)
    if (tenth !== undefined) {
      add(value + digit(tenth) / 10 + (cent ? digit(cent) / 100 : 0))
    }
    if (/^\s*[\u4e00-\u9fff]{1,2}半/.test(rest)) {
      add(value + 0.5)
    }
    if (/^\s*[毛角]/.test(rest)) {
      add(value / 10)
    }
  }
  if (/半/.test(text)) {
    add(0.5)
  }
  return found
}

export const saysNumber = (words: string, num: string): boolean => numbersSaid(words).has(num.replace('-', ''))

const bare = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
/** Whether the words speak of a thing by this name, in much the same words. */
export const saysName = (words: string, name: string): boolean =>
  bare(name) !== '' && (bare(words).includes(bare(name)) || sharedPart(name, words) >= 0.5)

/** 「记得」 and 「日记」 ask for nothing to be noted down. */
const NOT_ASKED = /记得|记不|忘记|日记|笔记|记者|记忆|登录|目录|别记|不要记|不用记|先不记|记录仪/g
const ASKED = /记|录|登记|加进|加到|加上|算进|算上|存(下|起|进|到|好)|放进/
/** Whether the owner wants noted down what they have not said themselves: they ask for it, or nod to a question. */
export const wantsNoted = (words: string): boolean => agrees(words) || ASKED.test(words.replace(NOT_ASKED, ' '))

/** 「3号线」, 「28 日用品」 are no days. */
const DAY_WORDS =
  /大前天|大后天|前天|后天|前晚|昨天|昨早|昨晚|昨夜|明天|明早|明晚|(?:上上|下下|上|下|这|本)?个?(?:周|星期|礼拜)[一二三四五六日天]|(?:\d{4}年)?(?:\d{1,2}月)?\d{1,2}[日号](?![元线楼院店用])/g
/** The days the words name, as far as they can be read, counted from the day they were said; empty when they name none. A
 *  bare 「周三」 may be the last or the next. */
export function daysSaid(words: string, today: string): Set<string> {
  const text = words.normalize('NFKC').replace(/(?<=\d)\s*([年月日号])\s*/g, '$1')
  const full = [...text.matchAll(/(?<!\d)(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g)].map(([, year, month, day]) => `${year}年${month}月${day}日`)
  return new Set([...(text.match(DAY_WORDS) ?? []), ...full].flatMap((word) => [dayNamed(word, today) ?? [], dayNamed(word, today, true) ?? []].flat()))
}

const MONEY: readonly [RegExp, string][] = [
  [/日元|日币|円/, '日元'],
  [/美元|美金|美刀/, '美元'],
  [/欧元/, '欧元'],
  [/港币|港元/, '港币'],
  [/韩元|韩币/, '韩元'],
  [/台币/, '台币'],
  [/英镑/, '英镑'],
  [/人民币|rmb/i, '元']
]
/** 「块」 and 「人民币」 are 「元」; anything else stays as it was written. */
export const plainUnit = (unit: string): string => (/^(块钱?|元钱)$/.test(unit) ? '元' : (MONEY.find(([word]) => word.test(unit))?.[1] ?? unit))
/** The currencies the words name outright. */
export const moneySaid = (words: string): string[] => MONEY.flatMap(([word, unit]) => (word.test(words) ? [unit] : []))
