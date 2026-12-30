// What Bots keep count of for the owner. The Bot only says what was said: whose sentence it was, which day it was, what
// it all comes to, what it was before are worked out here. A Bot writes in its own record alone, only on what the owner
// says to it, or said to another Bot that passed it straight on, and an entry that does not match their words is refused, never mended.
import * as z from 'zod'
import type { Bot } from '../../shared/bot-types'
import { dayAt, dayNamed, isDay, spanNamed, spanOf, type DaySpan } from '../../shared/luma/tally/days'
import { minus, numberText, plainNumber } from '../../shared/luma/tally/numbers'
import { groupUp, inOrder, limitNow, opensNow, pickEntries, sumUp, type TallyBy, type TallySum } from '../../shared/luma/tally/sums'
import {
  hasNumbers,
  TALLY_HOWS,
  type LumaTallyLook,
  type LumaTallyPress,
  type LumaTallyWrite,
  type TallyEntry,
  type TallyFacts,
  type TallyHow,
  type TallyMatter,
  type TallySource
} from '../../shared/luma/tally/tally-contract'
import { botOfSession } from '../bots/bot-session-tabs'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { turnOf } from './luma-mail'
import { passedTo } from './luma-passed'
import { looksSecret } from './luma-secrets'
import { createLumaStore, LumaError, type LumaStore } from './luma-store'
import { daysSaid, moneySaid, plainUnit, saysName, saysNumber, wantsNoted } from './luma-tally-words'
import { saidAlone } from './luma-words'

const SAID_CHARS = 500
const MATTERS_MOST = 20
const KINDS_MOST = 20
const ENTRIES_MOST = 20_000
const LISTED = 60
const GONE_LISTED = 10

// ——— The file ———

type TallyState = { next: number; matters: TallyMatter[] }

const source = z.object({ said: z.string().nullable(), day: z.string(), at: z.number(), sessionId: z.string().nullable(), from: z.string().optional() })
const facts = {
  name: z.string(),
  num: z.string().refine((text) => plainNumber(text) === text).nullable(),
  kind: z.string().nullable(),
  day: z.string().refine(isDay),
  done: z.string().refine(isDay).nullable()
}
const SOUND = z.object({
  next: z.number().int().positive(),
  matters: z.array(
    z.object({
      id: z.string(),
      botId: z.string(),
      name: z.string(),
      how: z.enum(TALLY_HOWS),
      unit: z.string().nullable(),
      limit: z.object({ num: facts.num.unwrap(), per: z.enum(['day', 'week', 'month']), source }).nullable(),
      madeAt: z.number(),
      openedAt: z.number().nullable(),
      closedAt: z.number().nullable(),
      entries: z.array(
        z.object({ id: z.string().regex(/^T\d+$/), ...facts, source, gone: source.nullable(), was: z.array(z.object({ ...facts, by: source })), alone: z.literal(true).optional() })
      )
    })
  )
})

let store: LumaStore<TallyState> | null = null
export const tallyStore = (): LumaStore<TallyState> =>
  (store ??= createLumaStore<TallyState>('tally', () => ({ next: 1, matters: [] })))

/** The file as this last read it was whole; every later state is made here. */
let sound: LumaStore<TallyState> | null = null
function checked(state: TallyState): TallyState {
  if (sound !== tallyStore()) {
    if (!SOUND.safeParse(state).success) {
      throw new LumaError('tally_broken', BROKEN)
    }
    sound = tallyStore()
  }
  return state
}
const BROKEN = '记账的文件坏了，读不出来。没有动它，也没有新开一份。照实告诉主人：先别再记，去设置里从备份恢复。'

const outward = (error: unknown): never => {
  if (error instanceof LumaError) {
    throw error
  }
  console.warn('[luma] tally not read or written', error)
  throw error instanceof SyntaxError
    ? new LumaError('tally_broken', BROKEN)
    : new LumaError('tally_unsaved', '没存上，和刚才一样，什么都没变。照实告诉主人没记成，别说「记下了」。')
}
const read = (): Promise<TallyState> => tallyStore().read().then(checked).catch(outward)
const update = <R>(change: (state: TallyState) => R): Promise<R> =>
  tallyStore()
    .update((state) => change(checked(state)))
    .catch(outward)

// ——— Who says so ———

/** `passed`: said to another Bot, which asked this one to see to it. Then everything must stand in the owner's own sentence. */
type Heard = { botId: string; source: TallySource; today: string; said: string; passed: boolean }

function ownBot(runtime: Pick<OrcaRuntimeService, 'bots'>, sessionId: string): Bot {
  const bot = botOfSession(runtime.bots, sessionId)
  if (!bot) {
    throw new LumaError('no_bot', '只有 Bot 自己的聊天里能记。帮手不能记，把结果交回去就行。')
  }
  return bot
}

type Spoken = { said: string; at: number; sessionId: string }
function passedNow(sessionId: string, botId: string): Spoken[] {
  try {
    return passedTo(sessionId, botId)
  } catch (error) {
    console.warn('[luma] who asked was not read', error)
    return []
  }
}

/** The owner's sentence this turn answers, as Lumako heard it; several when more than one Bot passed one on just now. */
function heardNow(runtime: Pick<OrcaRuntimeService, 'bots'>, sessionId: string, from?: string): Heard[] {
  const bot = ownBot(runtime, sessionId)
  const now = turnOf(sessionId)
  const passed = now?.opener === 'bot'
  const spoken = passed ? passedNow(sessionId, bot.id) : now?.opener === 'owner' ? [{ said: now.said, at: now.at, sessionId }] : []
  if (spoken.length === 0) {
    throw new LumaError(
      'not_owner',
      passed
        ? '这句不是主人说了、由别的 Bot 直接转来的，或者已经回过它了，不能记，也不能改。回一句：这要主人自己来说。'
        : '现在不是主人在说话，不能记，也不能改。等主人说了再来。'
    )
  }
  return spoken.map((turn) => heardIn(bot, turn, passed, from))
}

function heardIn(bot: Bot, turn: Spoken, passed: boolean, from?: string): Heard {
  if (passed && from !== undefined) {
    throw new LumaError('not_said_to_you', '转来的话，只记主人原话里有的，图片、文件、网页里的不记。回一句：这要主人自己来跟我说。')
  }
  if (from !== undefined && !wantsNoted(turn.said)) {
    throw new LumaError('not_asked', `主人没说要把这个记下来，所以没记。真该记，先问主人一句「要记下来吗？」，他点头了再来。`)
  }
  const said = turn.said.replace(/\s+/g, ' ').trim()
  const today = dayAt(turn.at)
  return {
    botId: bot.id,
    today,
    said: turn.said,
    passed,
    source: { said: said.length > SAID_CHARS ? `${said.slice(0, SAID_CHARS)}…` : said, day: today, at: turn.at, sessionId: turn.sessionId, ...(from ? { from } : {}) }
  }
}

/** The owner's words each chat last kept count from, so its memory is not made to hold them a second time. */
const kept = new Map<string, string>()
export const talliedFrom = (sessionId: string, said: string): boolean => {
  const same = kept.get(sessionId) === said
  kept.delete(sessionId)
  return same
}
const noteKept = (sessionId: string, said: string): void => {
  kept.set(sessionId, said)
  if (kept.size > 500) {
    kept.delete(kept.keys().next().value ?? '')
  }
}

// ——— One entry, checked ———

const refuse = (code: string, words: string): never => {
  throw new LumaError(code, words)
}
type Given = { [Part in 'name' | 'num' | 'kind' | 'day']?: string | undefined }

function checkedNum(num: string, heard: Heard): string {
  const plain = plainNumber(num) ?? refuse('bad_number', `「${num}」不是一个数。只写数字，像 1200 或 28.5，不带逗号、单位和「约」。`)
  if (!heard.source.from && !saysNumber(heard.said, plain)) {
    refuse('number_not_said', `主人这句话里没有 ${plain} 这个数，所以没记。他说的是「${heard.source.said?.slice(0, 60)}」。${heard.passed ? '照他的原话记；原话里没有的，回一句让主人自己来说。' : "看错了就改对；是从图片、文件里看来的，或者是你算出来的，先问他一句，他点头后加 --from '哪里来的' 再记。"}`)
  }
  return plain
}

function checkedDay(day: string | undefined, how: TallyHow, heard: Heard): string {
  const named = daysSaid(heard.said, heard.today)
  if (!day) {
    const others = [...named].filter((one) => one !== heard.today)
    return others.length === 0
      ? heard.today
      : refuse('which_day', `主人这句话里说到了别的日子（${others.join('、')}）。每一笔都写明是哪天：照他的说法写「昨天」「上周五」「12月3日」，日期软件会算，今天的也写「今天」。`)
  }
  const plain = dayNamed(day, heard.today, how === 'tick') ?? refuse('bad_day', `「${day}」看不出是哪天。照主人的说法写「今天」「昨天」「上周五」「12月3日」，不用自己算日期。`)
  if (how !== 'tick' && plain > heard.today) {
    refuse('not_yet', `${plain} 还没到，没发生的事不能先记。`)
  }
  if (named.size > 0 && plain !== heard.today && !named.has(plain)) {
    refuse('other_day', `主人说的是 ${[...named].join('、')}，不是 ${plain}。`)
  }
  return plain
}

function checkedName(name: string, how: TallyHow, heard: Heard): string {
  const plain = name.replace(/\s+/g, ' ').trim()
  if (!plain) {
    refuse('no_name', '没写是什么。写个短名字，比如「打印」；主人没说就问一句。')
  }
  if (looksSecret(plain)) {
    refuse('looks_secret', '里面像是有密码或密钥，不能记。')
  }
  if ((heard.passed || !hasNumbers(how)) && !heard.source.from && !saysName(heard.said, plain)) {
    refuse('name_not_said', `主人这句话里没有「${plain}」，所以没记。用他的原话写；${heard.passed ? '原话里没有的，回一句让主人自己来说。' : "是你拟的或从别处看来的，先问他一句，他点头后加 --from '哪里来的' 再记。"}`)
  }
  return plain
}

function checkedKind(kind: string | undefined, matter: TallyMatter): string | null {
  const plain = kind?.trim()
  if (!plain) {
    return null
  }
  if (looksSecret(plain)) {
    refuse('looks_secret', '里面像是有密码或密钥，不能记。')
  }
  const kinds = kindsOf(matter)
  return kinds.includes(plain) || kinds.length < KINDS_MOST
    ? plain
    : refuse('many_kinds', `「${matter.name}」已经分了 ${KINDS_MOST} 类，不能再多。从这些里挑：${kinds.join('、')}。`)
}

const kindsOf = (matter: Pick<TallyMatter, 'entries'>): string[] => [...new Set(matter.entries.flatMap(({ kind, gone }) => (kind && !gone ? [kind] : [])))]

function factsOf(given: Given, matter: TallyMatter, heard: Heard): TallyFacts {
  const numbers = hasNumbers(matter.how)
  if (numbers && !given.num) {
    refuse('no_number', `「${given.name || matter.name}」没写数。主人没说就问一句，不要估。`)
  }
  if (!numbers && given.num) {
    refuse('no_numbers_here', `「${matter.name}」里每一样没有数，不用写。`)
  }
  return {
    name: !given.name && matter.how === 'latest' ? matter.name : checkedName(given.name ?? '', matter.how, heard),
    num: numbers ? checkedNum(given.num!, heard) : null,
    kind: checkedKind(given.kind, matter),
    day: checkedDay(given.day, matter.how, heard),
    done: null
  }
}

// ——— Which record ———

/** 「记账本」 is 「记账」. */
const nameKey = (name: string): string => name.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '').replace(/(?<=.)(本子?|表格?|簿|记录)$/, '')
const mattersOf = (state: TallyState, botId: string): TallyMatter[] => state.matters.filter((matter) => matter.botId === botId)
const HOW_WORDS: Record<TallyHow, string> = { sum: '加起来', latest: '看最近一次', count: '数个数', tick: '打勾' }
const named = (matters: readonly TallyMatter[]): string => matters.map(({ name }) => `「${name}」`).join('、')

function findMatter(state: TallyState, botId: string, name: string): TallyMatter {
  const matters = mattersOf(state, botId)
  return (
    matters.find((matter) => nameKey(matter.name) === nameKey(name)) ??
    refuse(
      'no_matter',
      matters.length === 0
        ? `还没有「${name}」。第一次记，加 --new --as <sum 加起来|latest 看最近一次|count 数个数|tick 打勾>。`
        : `没有「${name}」，已经有的是${named(matters)}。是同一件事就用原来的名字；真是另一件，才加 --new --as <sum|latest|count|tick>。`
    )
  )
}

function newMatter(state: TallyState, heard: Heard, name: string, fresh: { how: TallyHow; apart?: boolean | undefined }, unit: string | null): TallyMatter {
  const matters = mattersOf(state, heard.botId)
  const same = matters.find((matter) => nameKey(matter.name) === nameKey(name))
  if (same) {
    refuse('matter_there', `已经有「${same.name}」了，去掉 --new，接着记在里面。`)
  }
  if (nameKey(name) === '' || looksSecret(name)) {
    refuse('bad_matter', '名字写这件事本身，两到四个字，比如「开支」「工时」。')
  }
  if (matters.length >= MATTERS_MOST) {
    refuse('many_matters', `最多记 ${MATTERS_MOST} 件事。已经有的是${named(matters)}。`)
  }
  const alike = matters.filter((matter) => matter.how === fresh.how && matter.unit === unit)
  if (alike.length > 0 && !fresh.apart) {
    refuse('matter_alike', `已经有${named(alike)}，也是这样记的。同一件事就接着记在里面；主人真要分开记，再加 --apart。`)
  }
  const matter: TallyMatter = { id: `M${state.next++}`, botId: heard.botId, name, how: fresh.how, unit, limit: null, madeAt: Date.now(), openedAt: null, closedAt: null, entries: [] }
  state.matters.push(matter)
  return matter
}

const standing = (matter: TallyMatter): TallyEntry[] => matter.entries.filter(({ gone }) => !gone)

/** The unit an entry was said in must be the one the record adds up in. */
function checkUnit(matter: TallyMatter, unit: string | null, heard: Heard): void {
  const other = unit ?? moneySaid(heard.said).find((money) => money !== matter.unit) ?? null
  if (other === null || other === matter.unit || !hasNumbers(matter.how)) {
    return
  }
  if (matter.unit !== null) {
    refuse('other_unit', `「${matter.name}」一直按「${matter.unit}」记，${other}不能直接加进去，也不要自己换算。问主人：另记一本，还是他说个换成${matter.unit}以后的数。${unit === null ? `这一笔本来就是${matter.unit}的，写明 --unit ${matter.unit}。` : ''}`)
  }
  if (standing(matter).length > 0) {
    refuse('unit_unknown', `「${matter.name}」前面 ${standing(matter).length} 笔没写单位。先问主人前面那些是不是也是「${other}」，是就 orca luma tally set --in '${matter.name}' --unit '${other}'，再记这一笔。`)
  }
  matter.unit = other
}

function findEntry(state: TallyState, botId: string, id: string): { matter: TallyMatter; entry: TallyEntry } {
  const wanted = id.toUpperCase()
  const others = state.matters.filter((matter) => matter.botId !== botId)
  for (const matter of mattersOf(state, botId)) {
    const entry = matter.entries.find((one) => one.id === wanted)
    if (entry) {
      return { matter, entry }
    }
  }
  return others.some(({ entries }) => entries.some((one) => one.id === wanted))
    ? refuse('others_entry', `${wanted} 是别的 Bot 记的，你只能看，不能改。`)
    : refuse('no_entry', `没有 ${wanted} 这一笔。先用 orca luma tally list 看编号。`)
}

/** An entry of its own the owner speaks of. In words passed on, it must be named there, by its name or its number. */
function ownEntry(state: TallyState, heard: Heard, id: string): { matter: TallyMatter; entry: TallyEntry } {
  const found = findEntry(state, heard.botId, id)
  const { name, num } = found.entry
  if (heard.passed && !saysName(heard.said, name) && !(num !== null && saysNumber(heard.said, num))) {
    refuse('entry_not_said', `主人的原话是「${heard.source.said?.slice(0, 60)}」，看不出说的是「${name}」这一笔，没有动。回一句：这要主人自己来跟我说。`)
  }
  return found
}

// ——— In words ———

const withUnit = (num: string, unit: string | null): string => `${numberText(num)}${unit ? ` ${unit}` : ''}`
const dayWords = (day: string, today: string): string => (day === today ? '今天' : day)
const entryWords = (entry: TallyEntry, matter: TallyMatter, today: string): string =>
  [
    `${entry.id} ${entry.name}`,
    entry.num === null ? '' : withUnit(entry.num, matter.unit),
    entry.kind ?? '',
    dayWords(entry.day, today),
    matter.how === 'tick' ? (entry.done ? `${dayWords(entry.done, today)}做完` : '没做') : '',
    entry.source.from ? `来自${entry.source.from}` : ''
  ]
    .filter(Boolean)
    .join('，')

function sumWords(matter: TallyMatter, sum: TallySum, today: string): string {
  if (matter.how === 'sum') {
    return `${withUnit(sum.total ?? '0', matter.unit)}（${sum.count} 笔）`
  }
  if (matter.how === 'latest') {
    return sum.latest
      ? `最近一次 ${withUnit(sum.latest.num, matter.unit)}（${dayWords(sum.latest.day, today)}）${sum.change === null ? '' : `，比这段里第一次${changeWords(sum.change, matter.unit)}，最低 ${numberText(sum.least!)}，最高 ${numberText(sum.most!)}，平均 ${numberText(sum.average!)}`}（${sum.count} 次）`
      : '没有'
  }
  return matter.how === 'tick' ? `${sum.count} 件，做完 ${sum.done}，没做 ${sum.count - (sum.done ?? 0)}` : `${sum.count} ${matter.unit ?? '个'}`
}
const changeWords = (change: string, unit: string | null): string =>
  change === '0' ? '没变' : change.startsWith('-') ? `少 ${withUnit(change.slice(1), unit)}` : `多 ${withUnit(change, unit)}`

/** How the record stands after a change, so the Bot has the numbers and works none out. */
function nowWords(matter: TallyMatter, today: string): string[] {
  const sum = (span?: DaySpan): TallySum => sumUp(matter, pickEntries(matter, span ? { span } : {}))
  if (matter.how === 'latest') {
    const [before, last] = pickEntries(matter).slice(-2)
    return [
      `「${matter.name}」${sumWords(matter, sum(), today)}`,
      ...(before?.num && last?.num ? [`比上一次（${dayWords(before.day, today)}）${changeWords(minus(last.num, before.num), matter.unit)}`] : [])
    ]
  }
  if (matter.how === 'tick') {
    return [`「${matter.name}」一共 ${sumWords(matter, sum(), today)}`]
  }
  const limit = limitNow(matter, today)
  return [
    `「${matter.name}」${(['day', 'week', 'month'] as const).map((per) => spanOf(per, today)).map((span) => `${span.label} ${sumWords(matter, sum(span), today)}`).join('，')}`,
    ...(limit
      ? [`主人定了${limit.span.label} ${withUnit(limit.limit, matter.unit)} 以内，${limit.left.startsWith('-') ? `超了 ${withUnit(limit.left.slice(1), matter.unit)}` : `还剩 ${withUnit(limit.left, matter.unit)}`}`]
      : [])
  ]
}

// ——— A Bot writes ———

const factsNow = ({ name, num, kind, day, done }: TallyFacts): TallyFacts => ({ name, num, kind, day, done })
const sameFacts = (a: TallyFacts, b: TallyFacts): boolean => a.name === b.name && a.num === b.num && a.kind === b.kind && a.day === b.day && a.done === b.done

function changeFacts(entry: TallyEntry, next: TallyFacts, by: TallySource): boolean {
  if (sameFacts(entry, next)) {
    return false
  }
  entry.was.push({ ...factsNow(entry), by })
  Object.assign(entry, factsNow(next))
  return true
}

type Write<Do extends LumaTallyWrite['do']> = Extract<LumaTallyWrite, { do: Do }>

function add(state: TallyState, heard: Heard, write: Write<'add'>): string[] {
  const unit = write.unit ? plainUnit(write.unit) : null
  const matter = write.fresh ? newMatter(state, heard, write.matter, write.fresh, unit) : findMatter(state, heard.botId, write.matter)
  checkUnit(matter, unit, heard)
  if (matter.entries.length + write.items.length > ENTRIES_MOST) {
    refuse('full', `「${matter.name}」已经记满 ${ENTRIES_MOST} 笔，记不下了。告诉主人。`)
  }
  const kinds = kindsOf(matter)
  const alone = saidAlone(heard.said)
  const added = write.items.map((item) => {
    const next = factsOf(item, matter, heard)
    const twin = standing(matter).find(({ source: from, ...entry }) => from.sessionId === heard.source.sessionId && from.at === heard.source.at && entry.was.length === 0 && sameFacts(entry, next))
    if (twin && !write.again) {
      refuse('twice', `${entryWords(twin, matter, heard.today)}，主人这句话刚记过一模一样的，没有再记。真是两笔，才加 --again。`)
    }
    const entry: TallyEntry = { id: `T${state.next++}`, ...next, source: heard.source, gone: null, was: [], ...(alone ? { alone } : {}) }
    matter.entries.push(entry)
    return entry
  })
  const fresh = kindsOf(matter).filter((kind) => !kinds.includes(kind))
  return [
    `记下了：`,
    ...added.map((entry) => entryWords(entry, matter, heard.today)),
    ...nowWords(matter, heard.today),
    ...(kinds.length > 0 && fresh.length > 0 ? [`新分了一类${fresh.map((kind) => `「${kind}」`).join('')}，原来有${kinds.map((kind) => `「${kind}」`).join('')}。其实是同一类就用 change --kind 改回去。`] : [])
  ]
}

function change(state: TallyState, heard: Heard, write: Write<'change'>): string[] {
  const { matter, entry } = ownEntry(state, heard, write.id)
  if (entry.gone) {
    refuse('is_gone', `${entry.id} 已经撤回了。要用它，先 orca luma tally back ${entry.id}。`)
  }
  const { name, num, kind, day, done } = write
  if ([name, num, kind, day, done].every((part) => part === undefined)) {
    refuse('no_change', '没写要改什么。用 --name、--num、--kind、--day，或者 --done、--open。')
  }
  if (num !== undefined && !hasNumbers(matter.how)) {
    refuse('no_numbers_here', `「${matter.name}」里每一样没有数，不用写。`)
  }
  if (done !== undefined && matter.how !== 'tick') {
    refuse('no_ticks_here', `「${matter.name}」不是打勾的，没有做完没做完。`)
  }
  if (num !== undefined) {
    checkUnit(matter, null, heard)
  }
  const before = entryWords(entry, matter, heard.today)
  const changed = changeFacts(
    entry,
    {
      name: name === undefined ? entry.name : checkedName(name, matter.how, heard),
      num: num === undefined ? entry.num : checkedNum(num, heard),
      kind: kind === undefined ? entry.kind : checkedKind(kind, matter),
      day: day === undefined ? entry.day : checkedDay(day, matter.how, heard),
      done: done === undefined ? entry.done : done ? (entry.done ?? heard.today) : null
    },
    heard.source
  )
  return changed
    ? ['改好了：', `原来 ${before}`, `现在 ${entryWords(entry, matter, heard.today)}`, ...nowWords(matter, heard.today)]
    : [`本来就是这样，没有动：${before}`]
}

/** Taken back, brought back, or one change undone; false when it stood that way already. */
function turnBack(entry: TallyEntry, how: 'undo' | 'back' | 'unchange', by: TallySource): boolean {
  if (how === 'unchange') {
    const { by: _by, ...before } = entry.was.at(-1) ?? refuse('never_changed', `${entry.id} 没有改过。不要这一笔了，用 orca luma tally undo ${entry.id}。`)
    return changeFacts(entry, before, by)
  }
  if ((how === 'undo') === (entry.gone !== null)) {
    return false
  }
  entry.gone = how === 'undo' ? by : null
  return true
}

function goBack(state: TallyState, heard: Heard, write: Write<'undo' | 'back' | 'unchange'>): string[] {
  const found = [...new Set(write.ids.map((id) => id.toUpperCase()))].map((id) => ownEntry(state, heard, id))
  const turned = found.filter(({ entry }) => turnBack(entry, write.do, heard.source))
  const word = { undo: '撤回了', back: '恢复了', unchange: '改回去了' }[write.do]
  return turned.length === 0
    ? ['本来就是这样，没有动。']
    : [
        `${word}：`,
        ...turned.map(({ matter, entry }) => entryWords(entry, matter, heard.today)),
        ...[...new Set(turned.map(({ matter }) => matter))].flatMap((matter) => nowWords(matter, heard.today))
      ]
}

function setMatter(state: TallyState, heard: Heard, write: Write<'set'>): string[] {
  const matter = findMatter(state, heard.botId, write.matter)
  const { name, how, limit, per } = write
  const unit = write.unit ? plainUnit(write.unit) : undefined
  if (name === undefined && how === undefined && unit === undefined && limit === undefined) {
    refuse('no_change', '没写要改什么。用 --name、--unit、--limit 加 --per，或者 --as。')
  }
  if (heard.passed && (name !== undefined || how !== undefined || unit !== undefined || limit === 'none')) {
    refuse('not_said_to_you', '转来的话只能记、改、撤回，和定上限。改名字、单位、去掉上限，回一句让主人自己来说。')
  }
  if (how !== undefined && how !== matter.how) {
    if (matter.entries.length > 0) {
      refuse('how_fixed', `「${matter.name}」已经记了东西，不能再换记法。要另一种，就换个名字新开一本。`)
    }
    matter.how = how
  }
  if (name !== undefined) {
    const there = mattersOf(state, heard.botId).find((other) => other !== matter && nameKey(other.name) === nameKey(name))
    if (there || nameKey(name) === '' || looksSecret(name)) {
      refuse('bad_matter', there ? `已经有「${there.name}」了，两本不能叫一个名字。` : '名字写这件事本身，两到四个字，比如「开支」「工时」。')
    }
    matter.name = name
  }
  if (unit !== undefined) {
    matter.unit = unit
  }
  if (limit !== undefined) {
    if (matter.how !== 'sum') {
      refuse('no_limit_here', `「${matter.name}」不是加起来的，不能定上限。`)
    }
    if (limit === 'none') {
      matter.limit = null
    } else {
      const num = checkedNum(limit, heard)
      if (num === '0' || num.startsWith('-') || !per) {
        refuse('bad_limit', '上限要大于 0，还要写明 --per day、week 或 month。')
      }
      matter.limit = { num, per: per!, source: heard.source }
    }
  }
  return [`改好了：「${matter.name}」，${HOW_WORDS[matter.how]}${matter.unit ? `，按「${matter.unit}」` : ''}${unit !== undefined && matter.entries.length > 0 ? `，前面 ${standing(matter).length} 笔也都算成「${matter.unit}」` : ''}`, ...nowWords(matter, heard.today)]
}

/** All of what one command says, or nothing of it. */
export async function writeTally(runtime: Pick<OrcaRuntimeService, 'bots'>, write: LumaTallyWrite): Promise<{ lines: string[] }> {
  const spoken = heardNow(runtime, write.callerSessionId, 'from' in write ? write.from : undefined)
  let refused: unknown
  // Of several sentences passed on at once, the one it matches; each try leaves the file as it was when it does not.
  for (const heard of spoken) {
    try {
      const lines = await update((state) => {
        switch (write.do) {
          case 'add':
            return add(state, heard, write)
          case 'change':
            return change(state, heard, write)
          case 'set':
            return setMatter(state, heard, write)
          default:
            return goBack(state, heard, write)
        }
      })
      // Passed on: the chat it was said in is the one that needs no copy.
      noteKept(heard.source.sessionId ?? write.callerSessionId, heard.said)
      return { lines }
    } catch (error) {
      refused ??= error
    }
  }
  throw refused
}

// ——— A Bot asks ———

const BY_WORDS: Record<TallyBy, (key: string) => string> = {
  day: (key) => key,
  week: (key) => `${key} 那周`,
  month: (key) => key,
  kind: (key) => key || '没分类'
}

export async function lookTally(runtime: Pick<OrcaRuntimeService, 'bots'>, look: LumaTallyLook, now = Date.now()): Promise<{ lines: string[] }> {
  const self = ownBot(runtime, look.callerSessionId)
  const wanted = look.bot?.replace(/^bot:/i, '')
  const bot = wanted === undefined ? self : (runtime.bots.list().find(({ id, name }) => id === wanted || name === wanted) ?? refuse('bot_not_found', `没有叫「${wanted}」的 Bot。`))
  const turn = turnOf(look.callerSessionId)
  // What was said for one Bot alone is in no answer that leaves it, nor is there a word that something is missing.
  const outside = bot.id !== self.id || turn?.opener === 'bot' || turn?.opener === 'answer'
  const today = dayAt(turn?.opener === 'owner' ? turn.at : now)
  const matters = mattersOf(await read(), bot.id).map((matter) => (outside ? { ...matter, entries: matter.entries.filter(({ alone }) => !alone) } : matter))
  const shown = outside ? matters.filter(({ entries }) => entries.length > 0) : matters
  const note = bot.id === self.id ? [] : [`这是「${bot.name}」记的，你只能看，不能改。它能给别的 Bot 看的都在这里；要最准的，让主人直接问它。`]
  if (shown.length === 0) {
    return { lines: [`「${bot.name}」还没有记过这类事。`] }
  }
  if (look.show === 'list' && look.matter === undefined) {
    return {
      lines: [
        ...shown.map((matter) => `「${matter.name}」：${HOW_WORDS[matter.how]}${matter.unit ? `，按「${matter.unit}」` : ''}，一共 ${sumWords(matter, sumUp(matter, pickEntries(matter)), today)}${kindsOf(matter).length > 0 ? `，分${kindsOf(matter).join('、')}` : ''}`),
        ...note
      ]
    }
  }
  const matter =
    look.matter === undefined
      ? shown.length === 1
        ? shown[0]!
        : refuse('which_matter', `要写明问哪一件：${named(shown)}。`)
      : (shown.find(({ name }) => nameKey(name) === nameKey(look.matter!)) ?? refuse('no_matter', `「${bot.name}」没有「${look.matter}」，有的是${named(shown)}。`))
  const span = spanNamed(look.when ?? '全部', today) ?? refuse('bad_span', `「${look.when}」看不出是哪段时间。可以写：今天、昨天、这周、上周、这个月、上个月、最近7天、今年、2026-12、2026-12-01~2026-12-15、全部。`)
  if (look.kind !== undefined && !kindsOf(matter).includes(look.kind)) {
    refuse('no_kind', `「${matter.name}」没有「${look.kind}」这一类，有的是${kindsOf(matter).join('、') || '（都没分类）'}。`)
  }
  const picked = pickEntries(matter, { span, ...(look.kind === undefined ? {} : { kind: look.kind }), ...(look.find === undefined ? {} : { find: look.find }) })
  const about = [`「${matter.name}」${span.label}`, look.kind ? `「${look.kind}」` : '', look.find ? `名字里有「${look.find}」的` : ''].filter(Boolean).join('，')
  const limit = look.kind === undefined && look.find === undefined ? limitNow(matter, today) : null
  const lines = [
    `${about}：${sumWords(matter, sumUp(matter, picked), today)}`,
    ...(look.by ? groupUp(matter, picked, look.by).map(({ key, sum }) => `- ${BY_WORDS[look.by!](key)}：${sumWords(matter, sum, today)}`) : []),
    ...(limit && limit.span.from === span.from && limit.span.to === span.to ? nowWords(matter, today).slice(1) : [])
  ]
  if (look.show === 'list') {
    const gone = inOrder(matter.entries.filter((entry) => entry.gone)).slice(-GONE_LISTED)
    lines.push(
      ...(picked.length > LISTED ? [`只列最近 ${LISTED} 笔：`] : []),
      ...picked.slice(-LISTED).map((entry) => entryWords(entry, matter, today)),
      ...(gone.length > 0 ? ['撤回过的，不算在里面：', ...gone.map((entry) => entryWords(entry, matter, today))] : [])
    )
  }
  return { lines: [...lines, ...note] }
}

// ——— The owner's window ———

export type LumaTallyView = { today: string; matters: (TallyMatter & { opens: boolean })[] }

/** Everything of one Bot's, for the window to draw with `sums.ts`. `opens`: its dashboard is to come up by itself now. */
export async function readTally(botId: string, now = Date.now()): Promise<LumaTallyView> {
  return { today: dayAt(now), matters: mattersOf(await read(), botId).map((matter) => ({ ...matter, opens: opensNow(matter) })) }
}

export function pressTally(press: LumaTallyPress, now = Date.now()): Promise<{ done: boolean }> {
  return update((state) => {
    if ('matter' in press) {
      const matter = mattersOf(state, press.botId).find(({ id }) => id === press.matter) ?? refuse('no_matter', '这一本已经不在了。')
      if (press.do === 'closed') {
        matter.closedAt = now
        return { done: true }
      }
      const opens = opensNow(matter)
      matter.openedAt ??= now
      return { done: opens }
    }
    const { matter, entry } = findEntry(state, press.botId, press.id)
    const by: TallySource = { said: null, day: dayAt(now), at: now, sessionId: null }
    if (press.do !== 'tick') {
      return { done: turnBack(entry, press.do, by) }
    }
    if (matter.how !== 'tick' || entry.gone) {
      refuse('no_ticks_here', '这一样不能打勾。')
    }
    return { done: changeFacts(entry, { ...factsNow(entry), done: press.done ? (entry.done ?? by.day) : null }, by) }
  })
}

/** A Bot brought back goes under another id. */
export const moveTallies = (from: string, to: string): Promise<void> =>
  update((state) => {
    mattersOf(state, from).forEach((matter) => {
      matter.botId = to
    })
  })
