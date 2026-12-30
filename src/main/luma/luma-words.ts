// Reading the owner's words without a model: which notes speak of the same thing, which day "下周三" is,
// what was said for one Bot alone, and whether a reply claims to have written something down.

/** Pairs too common to say what a sentence is about. */
const COMMON = new Set(
  '主人 一个 这个 那个 这些 那些 可以 需要 使用 记录 以后 不要 我们 他们 你们 什么 多少 怎么 为什 时候 一下 今天 明天 昨天 现在 这么 那么 还是 就是 没有 不是 知道 告诉 帮我 我的 你的 一句 句话 个月 这次 上次 的时 还有 已经 然后 因为 所以 如果 但是 或者 比如 改成 改为 来着 是不 不是 我这 这月 我下 我上 是什 么时 候去 去哪 在吗 可能 应该 觉得 想要 看看 顺便 剩多 还剩'.split(' ')
)

/** Subjects asked about in one set of words and noted in another: "钱够不够" finds "预算 3000 元". */
const SUBJECTS: readonly { asks: RegExp; says: RegExp }[] = [
  { asks: /钱|预算|花费|费用|开销|经费|花了多少|剩多少/, says: /预算|花费|费用|开销|开支|已花|花了|花\s*\d|\d\s*(元|块)/ },
  {
    asks: /行程|出差|旅行|旅游|出发|这趟|去哪|不在家|在不在|出门|机票|酒店/,
    says: /去[\u4e00-\u9fff]{2}|出差|旅行|旅游|行程|机票|酒店|航班|高铁/
  }
]

/** Two-character pieces and Latin words: enough to tell which notes speak of a subject, in Chinese too. */
export function wordsOf(text: string): Set<string> {
  const found = new Set((text.toLowerCase().match(/[a-z][a-z0-9_-]{2,}|\d{3,}/g) ?? []) as string[])
  for (const run of text.match(/[\u4e00-\u9fff]{2,}/g) ?? []) {
    for (let at = 0; at + 1 < run.length; at += 1) {
      const pair = run.slice(at, at + 2)
      if (!COMMON.has(pair)) {
        found.add(pair)
      }
    }
  }
  return found
}

const two = (value: number): string => String(value).padStart(2, '0')
export const dayText = (date: Date): string =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
const WEEK = '日一二三四五六'
export const todayText = (now: Date): string => `${dayText(now)}（周${WEEK[now.getDay()]}）`

/** The days and months the owner's words name relative to now, as `[words, date]`. */
export function daysNamed(text: string, now: Date): [string, string][] {
  const found: [string, string][] = []
  const day = (words: string, offset: number): void => {
    found.push([words, dayText(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset))])
  }
  for (const [words, offset] of [['大后天', 3], ['后天', 2], ['明天', 1], ['明晚', 1], ['昨天', -1]] as const) {
    if (text.includes(words) && !(words === '后天' && text.includes('大后天'))) {
      day(words, offset)
    }
  }
  // Weeks start on Monday, as they are spoken of in Chinese.
  const weekday = (now.getDay() + 6) % 7
  for (const match of text.matchAll(/(下下|下|上|这|本)?(?:个)?(?:周|星期|礼拜)([一二三四五六日天])/g)) {
    const index = (WEEK.indexOf(match[2] === '天' ? '日' : match[2]!) + 6) % 7
    const weeks = match[1] === '下下' ? 2 : match[1] === '下' ? 1 : match[1] === '上' ? -1 : 0
    day(match[0], index - weekday + weeks * 7)
  }
  for (const [words, offset] of [['下个月', 1], ['下月', 1], ['这个月', 0], ['本月', 0], ['上个月', -1]] as const) {
    if (text.includes(words)) {
      const month = new Date(now.getFullYear(), now.getMonth() + offset, 1)
      found.push([words, `${month.getFullYear()}-${two(month.getMonth() + 1)}`])
    }
  }
  return found
}

/** What a question looks for: its words, the subjects it is about, and the dates it names. */
export function wordsSought(text: string, now: Date): { words: Set<string>; says: RegExp[]; dates: string[] } {
  const dates = daysNamed(text, now).flatMap(([, date]) => {
    const [year, month, day] = date.split('-').map(Number)
    return day === undefined ? [] : [date, `${year}年${month}月${day}日`, `${month}月${day}日`]
  })
  return { words: wordsOf(text), says: SUBJECTS.filter(({ asks }) => asks.test(text)).map(({ says }) => says), dates }
}

/** How much of the shorter text the other one says too, 0 to 1. */
export function sharedPart(a: string, b: string): number {
  const [few, many] = [wordsOf(a), wordsOf(b)].toSorted((x, y) => x.size - y.size) as [Set<string>, Set<string>]
  return few.size === 0 ? 0 : [...few].filter((word) => many.has(word)).length / few.size
}

const ALONE =
  /(只|就|单)(跟|和|同|对|告诉)你(一个|自己)?(说|讲|聊|知道|的)?|只有你(一个)?(知道|能知道)|你(自己)?知道就(行|好)|保密|别(说|传|讲)出去|(别|不要|不许|不能|勿)(让|告诉|跟|和|给|透露给|对)[^，。,.!！]{0,8}(别的|其他|其它|另外|别人|任何人|bot|机器人)/i

/** Said for this Bot alone. */
export const saidAlone = (text: string): boolean => ALONE.test(text)
/** Only the asking to keep quiet, which is about what was said just before. */
export const aloneOnly = (text: string): boolean =>
  saidAlone(text) && wordsOf(text.replace(new RegExp(ALONE, 'gi'), '')).size <= 3

const CLAIM = /(记下|记住|记好|记上|记着|记录好)(了|啦|咯|：|:|，|。|！|$)|(已经?|都)(帮你|给你|替你)?记(下|住|好|上|录)?/
const NOT_CLAIM = /(没|没有|未|不)(能|有|法)?(真的?)?(帮你|给你)?记|要不要(我)?(帮你)?记|(不会|不能|不)记/

/** Whether a reply tells the owner that something is now written down. */
export const claimsNoted = (reply: string): boolean => CLAIM.test(reply) && !NOT_CLAIM.test(reply)

const YES = /^(好|可以|行|嗯|对|是|要|改|就(这样|这么|它)|ok|yes|同意|没问题|确定|成|没错|挺好)/i
const YET = /不|别|先|再|但|等|换|还是|能不能|？|\?/

/** A plain nod to what was just shown, with nothing further asked for. */
export const agrees = (text: string): boolean => {
  const plain = text.trim()
  return plain.length <= 20 && YES.test(plain) && !YET.test(plain)
}

/** Paths written in the owner's words, longest first at each place: a name may hold spaces, and Chinese goes
 *  on right after one. Only `there` says where it ends. */
export function pathsSaid(text: string, there: (path: string) => boolean): string[] {
  const found = new Set<string>()
  for (const match of text.matchAll(/(?<![A-Za-z])[A-Za-z]:[\\/]|\\\\[\w.-]+\\/g)) {
    const rest = text.slice(match.index).split(/[\r\n"<>|*?“”]/, 1)[0]!.slice(0, 400)
    for (let end = rest.length; end >= match[0].length; end -= 1) {
      const path = rest.slice(0, end)
      if (!/[\s，。；、,;：:]$/.test(path.slice(3)) && there(path)) {
        found.add(path)
        break
      }
    }
  }
  return [...found]
}
