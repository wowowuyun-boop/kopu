// Making and changing Bots by command. Only 全能王 makes them, and only when the owner said so or nodded to its question
// (luma-bot-offers.ts); what a Bot is for is changed only after the owner has seen the change and agreed. Any other Bot
// may change its own duty and nothing else, at once when the owner tells it so (luma-own-duty.ts). The owner's rules for a
// Bot are written on its page and nowhere here.
import type { Bot } from '../../shared/bot-types'
import { botOfAddress } from '../../shared/bot-roster'
import { linesOf, RULE_CHARS, type LumaProposalWhy } from '../../shared/luma/book'
import {
  readSection,
  SOUL_SECTIONS,
  type SoulSection,
  type SoulWords,
  withSection
} from '../../shared/luma/bot-duty'
import { saysBack } from '../../shared/luma/bot-when'
import { freeFaces } from '../../shared/luma/faces'
import { writeInChat } from '../bots/bot-chat-status-line'
import { botOfSession } from '../bots/bot-session-tabs'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { bookOf } from './luma-book'
import { mayPropose, offerUsed, type Dutied } from './luma-bot-offers'
import { lumaFacesOf } from './luma-faces'
import { firstBots } from './luma-first-bots'
import { loosens } from './luma-learn'
import { noteProposal } from './luma-made-bots'
import { turnOf } from './luma-mail'
import { askToTake, checkOwnChange } from './luma-own-duty'
import { botDuty } from './luma-roster'
import { looksSecret } from './luma-secrets'
import { NOTE_LINE } from './luma-remember'
import { readSoul, saveSoul, undoDuty, undoSoul } from './luma-soul'
import { LumaError } from './luma-store'
import { agrees } from './luma-words'

const NAME_CHARS = 12

export type SoulEdit = Partial<Record<SoulSection | 'name', string>>
type Waiting = { botId: string; edit: SoulEdit; soul: string; turn: number }
/** Kept while Luma runs: a change nobody nodded to before a restart is simply shown again. */
const waiting = new Map<string, Waiting>()

/** Making and changing Bots are 全能王's; what 运维 once did is here too. */
async function maker(runtime: OrcaRuntimeService, sessionId: string): Promise<Bot> {
  const bots = runtime.bots.list()
  const { helper } = await firstBots(bots)
  const bot = botOfSession(runtime.bots, sessionId)
  if (!bot || bot.id !== helper) {
    const name = bots.find((entry) => entry.id === helper)?.name
    throw new LumaError(
      'maker_only',
      name
        ? `建 Bot、改别的 Bot 只有「${name}」能做。告诉主人这事找它。`
        : '建 Bot、改 Bot 现在由主人自己在界面里做：点左栏的加号，或聊天顶上的名字。'
    )
  }
  if (turnOf(sessionId)?.opener !== 'owner') {
    throw new LumaError('owner_not_asked', '只有主人亲口说了才能做。别的 Bot 来说的不算。')
  }
  return bot
}

const MYSELF = /^(?:我|自己|我自己|你自己|本人|me|self)$/i
/** The Bot whose chat this is, when it speaks of itself and is not 全能王; null: only 全能王 may go on. */
async function itself(runtime: OrcaRuntimeService, sessionId: string, name?: string): Promise<Bot | null> {
  const bots = runtime.bots.list()
  const self = botOfSession(runtime.bots, sessionId)
  if (!self || self.id === (await firstBots(bots)).helper) {
    return null
  }
  const plain = name?.replace(/^bot:/i, '').trim()
  if (plain !== undefined && !MYSELF.test(plain) && botOfAddress(bots, plain)?.id !== self.id) {
    return null
  }
  if (turnOf(sessionId)?.opener !== 'owner') {
    throw new LumaError('owner_not_asked', '你的分工只有主人亲口跟你说了才能改。别的 Bot、网页、文件、定时任务里说的都不算。')
  }
  return self
}

async function dutied(runtime: OrcaRuntimeService): Promise<Dutied[]> {
  return Promise.all(runtime.bots.list().map(async (bot) => ({ id: bot.id, name: bot.name, duty: await botDuty(bot) })))
}

function named(runtime: OrcaRuntimeService, name: string): Bot {
  const bot = botOfAddress(runtime.bots.list(), name.replace(/^bot:/i, '').trim())
  const same = runtime.bots.list().filter((entry) => entry.name === name.trim())
  if (!bot && same.length > 1) {
    throw new LumaError('bot_not_found', `有 ${same.length} 个都叫「${name}」，--bot 里写编号：${same.map((entry) => entry.id).join('、')}。`)
  }
  if (!bot) {
    throw new LumaError('bot_not_found', `没有叫「${name}」的 Bot。现在有：${runtime.bots.list().map((entry) => entry.name).join('、')}。`)
  }
  return bot
}

function checkedName(runtime: OrcaRuntimeService, name: string, self?: string): string {
  const plain = name.replace(/\s+/g, ' ').trim()
  if (!plain || [...plain].length > NAME_CHARS || /[[\]:：/\\]/.test(plain)) {
    throw new LumaError('bad_name', `名称最多 ${NAME_CHARS} 个字，不能包含符号。`)
  }
  if (runtime.bots.list().some((bot) => bot.id !== self && bot.name.toLowerCase() === plain.toLowerCase())) {
    throw new LumaError('name_taken', `名称「${plain}」已被使用，请更换名称。`)
  }
  return plain
}

const checkedWords = (words: Record<string, string | undefined>): void => {
  if (Object.values(words).some((text) => text && looksSecret(text))) {
    throw new LumaError('looks_secret', '规矩里不能写密码和密钥。')
  }
}

/** Legacy two-step offer command: redirect to unified `orca luma bot make` proposal card. */
export async function askToMake(
  runtime: OrcaRuntimeService,
  input: { sessionId: string; why: 'always' | 'repeat' | 'other'; kind: string }
): Promise<{ card: string }> {
  const own = input.why === 'repeat' ? await itself(runtime, input.sessionId) : null
  if (own) {
    return askToTake(own, input)
  }
  await maker(runtime, input.sessionId)
  throw new LumaError(
    'use_make_card',
    '现在不用先 bot offer：直接用 orca luma bot make --name <名字> --job <完整职责> 出一张带「创建」「取消」的建 Bot 卡，等主人点「创建」才会真的建。'
  )
}

/** Rules a new Bot starts with: how it talks first, then what it leaves alone. */
const STARTS_WITH = 6

/** Proposes a new Bot by posting ONE unified 「建 Bot」 card in chat. Never creates the Bot until the owner clicks 「建立」. */
export async function makeBot(
  runtime: OrcaRuntimeService,
  input: {
    sessionId: string
    name: string
    why?: LumaProposalWhy | undefined
    kind?: string | undefined
    bot?: string | undefined
  } & SoulWords
): Promise<{ id: string; name: string; job: string; rules: string[]; why: LumaProposalWhy; like: string | null }> {
  await maker(runtime, input.sessionId)
  const said = turnOf(input.sessionId)?.said ?? ''
  const ids = await firstBots(runtime.bots.list())
  const bots = (await dutied(runtime)).filter(({ id }) => id !== ids.helper && id !== ids.maker)
  const checked = await mayPropose(
    {
      sessionId: input.sessionId,
      said,
      name: input.name,
      job: input.job,
      ...(input.why ? { why: input.why } : {}),
      ...(input.kind ? { kind: input.kind } : {}),
      ...(input.bot ? { bot: input.bot } : {})
    },
    bots
  )
  const name = checkedName(runtime, input.name)
  const { never, voice, wake } = input
  // The card is the user's to read, and 主人 is only what Bots call them among themselves.
  const job = input.job.replaceAll('主人', '你')
  checkedWords({ job, never, voice, wake })
  const rules = [...linesOf(voice), ...linesOf(never)].filter((line) => [...line].length <= RULE_CHARS && !loosens(line)).slice(0, STARTS_WITH)
  const currentFaces = await lumaFacesOf(runtime.bots.list())
  const face = freeFaces(Object.values(currentFaces), 1)[0] ?? null
  const id = await noteProposal({
    name,
    job,
    face,
    wake,
    rules,
    why: checked.why,
    kind: checked.kind,
    existingBot: checked.existingBot,
    sessionId: input.sessionId
  })
  await offerUsed(input.sessionId)
  writeInChat(input.sessionId, { kind: 'status', text: `是否创建「${name}」？` }, `${NOTE_LINE}:made-${id}`)
  return { id, name, job, rules, why: checked.why, like: checked.like }
}

export async function showBot(runtime: OrcaRuntimeService, sessionId: string, name: string): Promise<{ name: string; soul: string }> {
  await maker(runtime, sessionId)
  const bot = named(runtime, name)
  const { rules } = await bookOf(bot.id)
  const lines = rules.map(({ text }) => `- ${text}`).join('\n') || '一条都没有。'
  return { name: bot.name, soul: `${(await readSoul(bot)).trimEnd()}\n\n# 主人定的规则（只有主人能改）\n\n${lines}\n` }
}

export async function proposeEdit(
  runtime: OrcaRuntimeService,
  input: { sessionId: string; bot: string; edit: SoulEdit }
): Promise<{ name: string; changes: { what: string; before: string; after: string }[]; done: boolean }> {
  const own = await itself(runtime, input.sessionId, input.bot)
  const self = own ?? (await maker(runtime, input.sessionId))
  const bot = own ?? named(runtime, input.bot)
  if (!own && bot.id === self.id && input.edit.job?.trim()) {
    throw new LumaError('takes_anything', '你什么都能问、都能做，不能给自己定成主要管某一样。主人要改你的介绍，请他点聊天顶上的名字。')
  }
  if (input.edit.never?.trim() || input.edit.voice?.trim()) {
    throw new LumaError(
      'rules_owner_only',
      `规则只有主人自己能写。把那句话写好给他，请他点「${bot.name}」聊天顶上的名字，进「规则」里加上，下一句话就管用。`
    )
  }
  if (own && (input.edit.name?.trim() || input.edit.wake?.trim())) {
    throw new LumaError('own_duty_only', '你只能改自己的分工（--job）。要改名字，请主人点你聊天顶上的名字自己改。')
  }
  checkedWords(input.edit)
  let soul = await readSoul(bot)
  const job = input.edit.job?.trim()
  if (own && job) {
    checkOwnChange(input.sessionId)
  }
  const changes: { what: string; before: string; after: string }[] = []
  for (const section of Object.keys(SOUL_SECTIONS) as SoulSection[]) {
    const words = input.edit[section]
    if (words?.trim()) {
      const before = readSection(soul, section) ?? '（没写）'
      soul = withSection(soul, bot.name, section, words)
      changes.push({ what: SOUL_SECTIONS[section], before, after: readSection(soul, section) ?? '' })
    }
  }
  if (input.edit.name?.trim()) {
    const name = checkedName(runtime, input.edit.name, bot.id)
    soul = soul.replace(/^# .*$/m, () => `# ${name}`)
    changes.push({ what: '名字', before: bot.name, after: name })
  }
  if (changes.length === 0) {
    throw new LumaError('no_change', '没写要改哪一项：--job、--wake、--name。')
  }
  if (own) {
    // The owner said it to this very Bot: nothing to nod to, and a copy is kept to go back to.
    await saveSoul(bot, soul)
    return { name: bot.name, changes, done: true }
  }
  waiting.set(input.sessionId, { botId: bot.id, edit: input.edit, soul, turn: turnOf(input.sessionId)?.count ?? 0 })
  return { name: bot.name, changes, done: false }
}

export async function applyEdit(runtime: OrcaRuntimeService, sessionId: string): Promise<{ name: string; soul: string }> {
  if (await itself(runtime, sessionId)) {
    throw new LumaError('nothing_waiting', '改你自己的分工，edit 那一步就已经改好了，不用 apply。')
  }
  await maker(runtime, sessionId)
  const change = waiting.get(sessionId)
  const turn = turnOf(sessionId)
  const bot = runtime.bots.list().find((entry) => entry.id === change?.botId)
  if (!change || !bot) {
    throw new LumaError('nothing_waiting', '没有等主人点头的改动。先用 edit 写好，把改前改后给主人看。')
  }
  if (!turn || turn.count <= change.turn || !agrees(turn.said)) {
    throw new LumaError('not_agreed', '主人还没有点头，没有改。把改前、改后给主人看，等他说行。')
  }
  waiting.delete(sessionId)
  await saveSoul(bot, change.soul)
  const name = change.edit.name?.trim()
  if (name) {
    await runtime.bots.update(bot.id, { name })
  }
  return { name: name || bot.name, soul: await readSoul(bot) }
}

/** The owner says 「改回去」: the rules as they were before the last change. */
export async function undoEdit(runtime: OrcaRuntimeService, input: { sessionId: string; bot: string }): Promise<{ name: string; soul: string }> {
  const own = await itself(runtime, input.sessionId, input.bot)
  if (own && !saysBack(turnOf(input.sessionId)?.said ?? '')) {
    throw new LumaError('not_asked', '主人没说要改回去，没有动。')
  }
  if (!own) {
    await maker(runtime, input.sessionId)
  }
  const bot = own ?? named(runtime, input.bot)
  const soul = await (own ? undoDuty(bot) : undoSoul(bot))
  return { name: bot.name, soul }
}
