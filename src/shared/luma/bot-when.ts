// When 全能王 makes a Bot, when it asks first, and when it says nothing of it: told from the owner's own words, without
// a model. The same titles and answers stand on the card the owner sees and are read back from the sentence it sends.
import { CARD_FENCE } from './cards/card-text'

const MAKES = '(?:新建|创建|建|做|弄|搞|加|开|来|配|添|要|招)'
const NAMED = new RegExp(
  `${MAKES}(?:立|出)?\\s*(?:多?一?[个只位]|个新的?|新的?)?[^。！？!?，,；;\\n]{0,16}?(?:bot(?![a-z])|机器人|助手|专管的|专门[^。，,\\n]{1,8}的(?=$|[吧呀啊。！!\\s]))(?!\\s*的?(?:图|画|照片|视频|动画|故事|网页|网站|模型|玩具|头像|海报|文案|文章|介绍|表|ppt|程序|代码|比赛))`,
  'i'
)
/** 「给我建一个「翻译」」, as the button under a reply says it. */
const QUOTED = /(?:新建|创建|建)\s*(?:一?[个只位])?\s*[「『“"][^」』”"\n]{1,12}[」』”"]\s*(?:吧|呀|啊)?[。！!]?$/
const NOT = new RegExp(`(?:怎么|如何|为什么|要不要|该不该|能不能不|用不用|别|不要|不用|不必|不想|先不|没让你|谁)[^。，,；;\\n]{0,8}${MAKES}`)

/** The owner says in so many words that there should be a new Bot. */
export const saysMake = (said: string): boolean => (NAMED.test(said) || QUOTED.test(said.trim())) && !NOT.test(said)

/** 「再建一个」: one more beside a Bot that has it already is what they want. */
export const saysAnother = (said: string): boolean =>
  saysMake(said) && /(?:另外|另|再|重新|单独)\s*(?:给我|帮我)?\s*(?:新建|创建|建|开|弄|来|搞|加|做)/.test(said)

const FOR_GOOD = /(?:以后|今后|往后|从今天起|从现在起|从今往后)[^。！？!?\n]{0,16}?(?:你|帮|替|给我|别|不用|不要|不必|不管|也|都|归|由|交给)|你[^。！？!?\n]{0,4}(?:以后|今后|往后|一直)/
const OF_DUTY = /分工|职责|主要管|归你管|交给你管|(?:别|不用|不要|不必|也|还|只|多)(?:再)?(?:帮我|替我)?管/
/** Handed over to be read, translated or written: what comes after is no word of the owner's to this Bot. */
const HANDS_OVER = /^[^：:\n]{0,30}(?:看|读|念|翻译|译|润色|总结|概括|改写|写|抄|回复|说|内容|网页|文件|邮件|原文|这[段句封篇])[^：:\n]{0,20}[：:\n]/
const ASKS_OF_IT = /(?:是|管|做)(?:什么|哪些|啥)|(?:还|也)[^，。]{0,10}[吗么][?？]?$/
/** The owner speaks of what a Bot is to do from now on, not of one thing to be done. Nothing quoted or pasted counts:
 *  a Bot's duty is changed on these words alone. */
export function saysDuty(said: string): boolean {
  const own = said.replace(/```[\s\S]*?(?:```|$)|「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*"/g, ' ').trim()
  const words = HANDS_OVER.test(own) ? own.split(/[：:\n]/, 1)[0]! : own
  return words.length <= 100 && (FOR_GOOD.test(words) || (OF_DUTY.test(words) && !ASKS_OF_IT.test(words)))
}

/** The owner wants the last change taken back. */
export const saysBack = (said: string): boolean => /改回|换回|变回|恢复|还原|撤回|撤销|按原来|(?:还是|照)原来|不改了|别改了/.test(said)

const RECORDS = /记(?!者|忆)|账|报销|工时|进度|台账|统计|登记|预算|花销|开支|单词|生词|日程|日历|行程|出行|清单|名单|库存|打卡/
/** Whether a Bot is there to keep a record of something: what goes into that is its to write, whoever is told. */
export const keepsRecord = (duty: string | null): boolean => duty !== null && RECORDS.test(duty)

const WRITES_DOWN = /花了\s*\d|\d(?:\s*[元块])?\s*[。！!]?$|不算|撤回|恢复|记|账|加(?:上|一|个|进|到)|改(?:成|为|到|回)|删|划掉|去掉|更新|添|补一?[笔条]/
const ASKS = /[?？]|吗|多少|几[个天号点次]|什么|哪|怎么|有没有|是不是|是否|查一下/
/** Only wants to know something: nothing is to be written. */
export const onlyAsks = (words: string): boolean => ASKS.test(words) && !WRITES_DOWN.test(words)

/** Kinds of work people have many words for, so a Bot that does it is found under any of them. */
const KINDS = [
  /记账|管账|记[^，。,\n]{0,3}账|花了\s*\d|账本|账目|花销|开销|开支|花费|花了多少|报销|预算|收支|财务/,
  /行程|出行|出门|旅行|旅游|订票|机票|酒店|路线/,
  /翻译|译成|译文/,
  /单词|英语|日语|外语|口语/,
  /文案|作文|写作|润色|改稿|周报/,
  /日程|日历|排期|安排时间/
]
const pairs = (text: string): Set<string> => {
  const found = new Set<string>()
  for (const run of text.toLowerCase().match(/[\u4e00-\u9fff]{2,}|[a-z]{3,}/g) ?? []) {
    if (/^[a-z]/.test(run)) {
      found.add(run)
    } else {
      for (let at = 0; at + 1 < run.length; at += 1) {
        found.add(run.slice(at, at + 2))
      }
    }
  }
  return found
}
/** Two names or duties for the same sort of thing. */
export function sameKind(a: string, b: string): boolean {
  const [one, two] = [a.trim(), b.trim()]
  if (!one || !two) {
    return false
  }
  if (one === two || KINDS.some((kind) => kind.test(one) && kind.test(two))) {
    return true
  }
  const [few, many] = [pairs(one), pairs(two)].toSorted((x, y) => x.size - y.size) as [Set<string>, Set<string>]
  return few.size > 0 && [...few].filter((pair) => many.has(pair)).length / few.size >= 0.6
}

export type OfferWhy = 'always' | 'repeat' | 'other'
export type OfferWords = { title: string; yes: string; no: string }

export function offerWords(why: OfferWhy, kind: string, { self = '管', bot = '' }: { self?: string | undefined; bot?: string } = {}): OfferWords {
  if (why === 'always') {
    return { title: `建个专门${kind}的，还是我来${self}？`, yes: `建个专门${kind}的`, no: `你来${self}就行` }
  }
  return why === 'repeat'
    ? { title: `${kind}你常找我，要不要建个专门的？`, yes: '建一个', no: '不用，你来就行' }
    : { title: `放进「${bot}」，还是另建一个？`, yes: '另建一个', no: `放进「${bot}」` }
}

/** The card itself, for the Bot to put into its reply as it is. */
export function offerCard({ title, yes, no }: OfferWords): string {
  const items = [{ id: 'a', title: yes }, { id: 'b', title: no }]
  const components = [
    { id: 'root', component: 'Card', children: ['t', 'l'] },
    { id: 't', component: 'Title', text: title },
    { id: 'l', component: 'List', mode: 'choices', selectionMode: 'single', items }
  ]
  return `\`\`\`${CARD_FENCE}\n${JSON.stringify({ createSurface: { fallbackText: `${title}${yes}、${no}`, components } })}\n\`\`\``
}

const NOD = /^(?:好|可以|行|嗯|对|是|要|建吧?|建一个|就(?:这样|这么)|ok|yes|同意|没问题|成)(?:的|了|吧|呀|啊|嗯|好|，?建吧?|，?建一个)*[。！!]?$/i
const NO = /^(?:不|别|算了|先不|没必要|你来|你自己|你记|还是你|放进|就放)/

/** What the owner said to such a question, pressed or typed; null when they spoke of something else. */
export function offerAnswer({ title, yes, no }: OfferWords, said: string): 'yes' | 'no' | null {
  const text = said.trim()
  const changed = text.startsWith(`改一下。${title}换成`) ? text.slice(`改一下。${title}换成`.length).split('，不要')[0]! : null
  const rest = (changed ?? (text.startsWith(title) ? text.slice(title.length) : text)).trim()
  if (rest === yes || (yes.startsWith(rest) && rest.length >= 3)) {
    return 'yes'
  }
  if (rest === no || NO.test(rest)) {
    return rest.length <= 20 ? 'no' : null
  }
  return NOD.test(rest) || (rest.length <= 12 && /另建|单独建|专门建|建一?个专门/.test(rest)) ? 'yes' : null
}
