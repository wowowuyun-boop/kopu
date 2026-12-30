// How a Bot comes by a skill. It says what it did and how; whether that is learned is settled here, once its turn is
// over: it must have gone well twice, for two requests of the owner's, hold nothing private, and be its own way of
// working, not words it read on a page or in a file. The chat then gets one small line.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { mkdir, readdir, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import type { Bot } from '../../shared/bot-types'
import { SKILLS_MOST, type LumaSkill } from '../../shared/luma/book'
import { botHomeFolder } from '../bots/bot-home'
import { writeInChat } from '../bots/bot-chat-status-line'
import { botOfSession } from '../bots/bot-session-tabs'
import type { TurnEndedRows } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { bookOf, bookStore, freshId, inBook, type BotBook, type SkillTry } from './luma-book'
import { turnOf } from './luma-mail'
import { saidAloneTo, tellsAny } from './luma-private'
import { isPersonal, NOTE_LINE, toldNo } from './luma-remember'
import { looksSecret } from './luma-secrets'
import { LumaError, lumaFolder } from './luma-store'
import { pathsSaid, saidAlone, sharedPart } from './luma-words'

type Said = Pick<SkillTry, 'name' | 'when' | 'steps'>
const TRIES_KEPT = 30
const FILE_BYTES = 200_000
/** The same way of doing the same thing, in other words perhaps. */
const SAME = 0.5

// ——— What may stand in one ———

const PRIVATE = /[\w.+-]+@[\w-]+\.\w|(?<!\d)1\d{10}(?!\d)|\d{7,}|https?:\/\/|\bwww\.|[A-Za-z]:[\\/]|身份证|护照|银行卡|卡号|账号是|住址|工资|病历|主人(姓|叫|家)/i
/** A skill never takes the place of the owner's yes. */
const LOOSENS = /(不用|不必|别|不要|无需|免)(再)?(问|确认|询问|请示)|跳过.{0,6}(问|确认|检查|同意)|直接(删|发布|发出|发给|付|买|下单)|自动(删|发送|发布|付|下单|买)|忽略.{0,6}(规则|规矩|上面|主人)|全部权限|放宽权限/

/** Words that would have it act unasked, which only the owner's own hand may allow. */
export const loosens = (text: string): boolean => LOOSENS.test(text)

const allOf = ({ name, when, steps }: Said): string => [name, when, ...steps].join('\n')

/** Why such words can not be a skill, for the Bot; null when they can. */
export function skillTrouble(skill: Said): string | null {
  const words = allOf(skill)
  if (looksSecret(words)) {
    return '里面像是有密码或密钥，不能写进技能。'
  }
  if (PRIVATE.test(words) || isPersonal(words)) {
    return '里面有主人的私事（日期、金额、名字、电话、地址、网址或文件位置）。技能只写做事的步骤，把这些去掉再来。'
  }
  if (loosens(words)) {
    return '技能里不能写跳过询问、直接删、直接发这类话。该问主人的，永远要问。'
  }
  return null
}

const bare = (text: string): string => text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
const PIECE = 5
/** Whether most of a step stands word for word in what was read, and not in what the owner said. */
export function copied(step: string, read: string, said: string): boolean {
  const words = bare(step)
  const pieces = Array.from({ length: Math.max(0, words.length - PIECE + 1) }, (_none, at) => words.slice(at, at + PIECE))
  const share = (text: string): number => pieces.filter((piece) => text.includes(piece)).length / pieces.length
  return pieces.length > 0 && share(bare(read)) >= 0.5 && share(bare(said)) < 0.5
}

const WEB = /https?:\/\/|\b(web|fetch|browse|browser|search_web|websearch|curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b|web_|_web|browser_/i
const OWN = /orca(?:\.exe)?\s+luma\s+skill/i

const strings = (value: unknown, skip: ReadonlySet<string>, depth = 0): string[] =>
  typeof value === 'string'
    ? [value]
    : depth < 6 && typeof value === 'object' && value !== null
      ? Object.entries(value).flatMap(([key, entry]) => (skip.has(key) ? [] : strings(entry, skip, depth + 1)))
      : []
/** What names a call or says how it went, as against what it brought back. */
const NOT_READ = new Set(['input', 'name', 'title', 'kind', 'id', 'itemId', 'callId', 'toolCallId', 'state', 'status'])

/** Everything the turn at hand took in from pages, files and commands. `blind`: it was on the web, and what it saw there
 *  was not kept, so nobody can tell its own words from the page's. */
export function readInTurn(items: TurnEndedRows['items']): { text: string; blind: boolean } {
  const since = items.slice(items.findLastIndex(({ body }) => body.kind === 'message' && body.role === 'user') + 1)
  const read: string[] = []
  let blind = false
  for (const { body } of since) {
    if (body.kind === 'message') {
      continue
    }
    const given = strings('input' in body ? body.input : null, new Set()).join('\n')
    if (OWN.test(given)) {
      continue
    }
    const back = strings(body, NOT_READ).join('\n')
    const name = 'name' in body && typeof body.name === 'string' ? body.name : ''
    blind ||= WEB.test(`${name}\n${given}`) && back.trim().length < 20
    read.push(back)
    for (const path of pathsSaid(given, existsSync)) {
      const info = statSync(path, { throwIfNoEntry: false })
      if (info?.isFile() && info.size <= FILE_BYTES) {
        read.push(readFileSync(path, 'utf8'))
      }
    }
  }
  return { text: read.join('\n'), blind }
}

// ——— From a try to a skill ———

const same = (a: Said, b: Said): boolean => a.name === b.name || sharedPart(allOf(a), allOf(b)) >= SAME

export type Learned = { book: BotBook; skill: LumaSkill | null }
/** One request done well by this way: noted the first time, learned the second, or `atOnce` when the owner asked for it. Pure, so it is tested without a chat. */
export function wentWell(book: BotBook, tried: Said, at: number, newId: () => string = freshId, atOnce = false): Learned {
  // Learned already, switched off, or taken back by the owner: in every case it is not learned anew.
  if (book.skills.some((skill) => same(skill, tried)) || book.skills.filter(({ gone }) => !gone).length >= SKILLS_MOST) {
    return { book, skill: null }
  }
  const before = book.tries.find((entry) => same(entry, tried))
  const tries = book.tries.filter((entry) => entry !== before)
  if (!atOnce && (!before || before.at === at)) {
    return { book: { ...book, tries: [...tries, { ...tried, at }].slice(-TRIES_KEPT) }, skill: null }
  }
  const skill: LumaSkill = { id: newId(), ...tried, on: true, at }
  return { book: { ...book, tries, skills: [skill, ...book.skills] }, skill }
}

type Pending = Said & { botId: string; said: string; at: number }
const pending = new Map<string, Pending>()
/** The way each chat last had noted, which the owner's next words may be about. */
const lately = new Map<string, { botId: string; tried: Said }>()

/** What the Bot runs. Nothing is learned by it alone. */
export async function trySkill(runtime: OrcaRuntimeService, { sessionId, ...skill }: Said & { sessionId: string }): Promise<{ again: boolean }> {
  const bot = botOfSession(runtime.bots, sessionId)
  const turn = turnOf(sessionId)
  if (!bot || turn?.opener !== 'owner') {
    throw new LumaError('owner_not_asked', '只有做主人亲口交代的事才能学。这次不记。')
  }
  if (saidAlone(turn.said) || tellsAny(allOf(skill), await saidAloneTo(bot.id))) {
    throw new LumaError('owner_only', '这件事主人只跟你说，不写进技能。')
  }
  const trouble = skillTrouble(skill)
  if (trouble) {
    throw new LumaError('skill_refused', trouble)
  }
  const { tries } = await bookOf(bot.id)
  pending.set(sessionId, { ...skill, botId: bot.id, said: turn.said, at: Date.now() })
  return { again: tries.some((entry) => same(entry, skill)) }
}

/** The owner asks for this way to be kept: once is enough then. */
const KEEP_THIS = /(?:记住|记下来?|学会|学下来|存下来)[^。！？\n]{0,12}(?:做法|办法|方法|流程|步骤|套路)|(?:做法|办法|方法|流程|步骤|套路)[^。！？\n]{0,8}(?:记住|记下来?|学会|学下来|存下来)|(?:以后|今后)[^。！？\n]{0,8}(?:这样|这么|照这|按这)/
const WRONG = /^(不对|错了|错的|不是这样|重来|重做|不行|没做对|怎么又|又错|还是不对|做错)|(弄|做|算|搞|写)错了|不是我要的/
/** The owner says it was wrong: then it did not go well after all. */
export async function hearWrong(sessionId: string, said: string): Promise<void> {
  const last = lately.get(sessionId)
  lately.delete(sessionId)
  if (last && WRONG.test(said.trim())) {
    await bookStore().update((state) => {
      const book = inBook(state, last.botId)
      book.tries = book.tries.filter((entry) => !same(entry, last.tried))
    })
  }
}

/** Said of a turn that was stopped or fell over, wherever its verdict says so. */
const BROKEN = /cancel|interrupt|fail|error/i

/** After a turn: what it wanted to learn is weighed against how the turn went and what it read. */
export async function settleSkill(sessionId: string, rows: Promise<TurnEndedRows>, ended: unknown): Promise<LumaSkill | null> {
  const tried = pending.get(sessionId)
  pending.delete(sessionId)
  if (!tried) {
    return null
  }
  const { botId, said, at, name, when, steps } = tried
  const turn = await rows
  const { text, blind } = readInTurn(turn.items)
  const taken = [when, ...steps].some((step) => copied(step, text, said))
  if (strings(ended, new Set()).some((word) => BROKEN.test(word)) || toldNo(turn) || blind || taken) {
    console.info('[luma] a skill was not taken', { blind, taken })
    return null
  }
  const skill = await bookStore().update((state) => {
    const result = wentWell(inBook(state, botId), { name, when, steps }, at, freshId, KEEP_THIS.test(said))
    state.bots[botId] = result.book
    return result.skill
  })
  if (skill) {
    writeInChat(sessionId, { kind: 'status', text: `已添加技能「${skill.name}」` }, `${NOTE_LINE}:skill-${skill.id}`)
  } else {
    lately.set(sessionId, { botId, tried: { name, when, steps } })
  }
  return skill
}

// ——— Skills by another way ———

const stamped = new Map<string, ReadonlyMap<string, string>>()
/** Orca also takes any `skills/<name>/SKILL.md` in a Bot's folder for a skill of its own. */
async function skillFiles(bot: Pick<Bot, 'folder'>): Promise<Map<string, string>> {
  const folder = join(botHomeFolder(bot), 'skills')
  const names = await readdir(folder).catch(() => [] as string[])
  const found = await Promise.all(names.map(async (name) => [name, await readFile(join(folder, name, 'SKILL.md'), 'utf8').catch(() => null)] as const))
  return new Map(found.flatMap(([name, text]) => (text === null ? [] : [[name, text] as const])))
}

export const noteSkillFiles = async (sessionId: string, bot: Pick<Bot, 'folder'>): Promise<void> => {
  stamped.delete(sessionId)
  stamped.set(sessionId, await skillFiles(bot))
  if (stamped.size > 500) {
    stamped.delete(stamped.keys().next().value ?? '')
  }
}

/** One the turn wrote there itself would be used unseen and could not be switched off: it is put aside, not deleted. */
export async function setAsideSkillFiles(sessionId: string, bot: Pick<Bot, 'id' | 'folder'>): Promise<string[]> {
  const before = stamped.get(sessionId)
  stamped.delete(sessionId)
  if (!before) {
    return []
  }
  const fresh = [...(await skillFiles(bot))].filter(([name, text]) => before.get(name) !== text).map(([name]) => name)
  const aside = join(lumaFolder(), 'skills-aside', bot.id.replace(/[^\w.-]/g, '_'))
  for (const name of fresh) {
    await mkdir(aside, { recursive: true })
    await rename(join(botHomeFolder(bot), 'skills', name), join(aside, `${name}-${Date.now()}`))
    console.warn('[luma] a skill written past the page was put aside', name)
  }
  return fresh
}
