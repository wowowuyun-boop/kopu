// Bots asking each other: to and fro a few times over one thing, never a chain, and nothing the owner told one Bot alone.
import { parseOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import { botOfAddress, parseBotAddress } from '../../shared/bot-roster'
import { TOLD } from '../../shared/luma/bot-mail'
import { onlyAsks } from '../../shared/luma/bot-when'
import { botOfSession } from '../bots/bot-session-tabs'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { firstBots } from './luma-first-bots'
import { saidAloneTo, tellsAny } from './luma-private'
import { looksSecret } from './luma-secrets'
import { watchAsker } from './luma-silent'
import { notePassed } from './luma-passed'
import { callAsChat } from './luma-session-call'
import { LumaError } from './luma-store'
import { saidAlone, todayText } from './luma-words'

/** How often one Bot may ask another over what the owner wants once. */
const ASKS_MOST = 3
/** What opened each chat's newest turn, whom it asked since the owner last spoke, and what it passed on for them. `bot`:
 *  another Bot's question; `answer`: what came back to this one's own. `wants`: the owner's words it is still at. */
type Turn = {
  opener: 'owner' | 'bot' | 'answer' | 'other'
  asked: Map<string, { times: number; turn: number }>
  passed: string[]
  count: number
  said: string
  at: number
  wants: { said: string; at: number } | null
}
const turns = new Map<string, Turn>()
export const turnOf = (sessionId: string): Readonly<Turn> | undefined => turns.get(sessionId)

export function noteTurnOpener(sessionId: string, opener: Turn['opener'], said = ''): void {
  const before = turns.get(sessionId)
  turns.delete(sessionId)
  turns.set(sessionId, {
    opener,
    asked: opener === 'owner' ? new Map() : (before?.asked ?? new Map()),
    passed: opener === 'owner' ? [] : (before?.passed ?? []),
    count: (before?.count ?? 0) + 1,
    said,
    at: Date.now(),
    wants: opener === 'owner' ? { said, at: Date.now() } : opener === 'answer' ? (before?.wants ?? null) : null
  })
  if (turns.size > 1_000) {
    turns.delete(turns.keys().next().value ?? '')
  }
}

/** Checks mail a Bot's chat is about to send or reply; other senders and other mail pass. */
export async function checkBotMail(
  runtime: OrcaRuntimeService,
  mail: { from?: string; to?: string; type?: string; subject?: string; body?: string; reply?: boolean }
): Promise<void> {
  const sessionId = process.env.LUMA_ROOT && mail.from ? parseOrcaSessionAddress(mail.from) : null
  const bot = sessionId ? botOfSession(runtime.bots, sessionId) : null
  const named = mail.to ? parseBotAddress(mail.to) : null
  const target = named ? botOfAddress(runtime.bots.list(), named) : null
  if (!sessionId || !bot || (!mail.reply && !target)) {
    return
  }
  const turn = turns.get(sessionId)
  if (mail.reply && turn?.opener !== 'bot' && turn?.opener !== 'answer') {
    return
  }
  const words = `${mail.subject ?? ''}\n${mail.body ?? ''}`
  if (looksSecret(words)) {
    throw new LumaError('looks_secret', '这里面像是有密码或密钥，不能发给别的 Bot。去掉再发。')
  }
  if (tellsAny(words, await saidAloneTo(bot.id))) {
    throw new LumaError('owner_only', '这里面有主人只跟你说的事，不能告诉别的 Bot。只回「没有记录」，也不要提有这么回事。')
  }
  if (!target || (mail.type !== 'question' && mail.type !== 'handoff')) {
    return
  }
  const before = turn?.asked.get(target.id)
  // An answer may be asked about again where it came from, and leads to nobody else.
  if (turn?.opener === 'bot' || (turn?.opener === 'answer' && !before)) {
    throw new LumaError('no_chain', '你正在回别的 Bot 的话，不能再去问别人。只答你知道的，不知道就说不知道。')
  }
  if (before && (before.turn === turn?.count || before.times >= ASKS_MOST)) {
    throw new LumaError(
      'asked_already',
      before.times >= ASKS_MOST ? `这件事已经来回问过「${target.name}」${ASKS_MOST} 次了。直接告诉主人现在的结果、还缺什么。` : `刚问过「${target.name}」，等它回了再说。`
    )
  }
  turn?.asked.set(target.id, { times: (before?.times ?? 0) + 1, turn: turn.count })
  if (mail.type === 'question') {
    watchAsker(sessionId)
  }
}

/** The owner sends it there themselves: 「让账本弄」, 「让它也建一个」. */
const sendsTo = (said: string, name: string): boolean => said.includes(name) || /(?:让|叫|给|问|找|跟)它/.test(said)

/** What the owner wants of another Bot is passed on with their own words, so the Bot that has it need not take another's word
 *  for them: while the owner is the one speaking, or an answer on the same thing just came. Null for a mere question. */
async function toldFor(runtime: OrcaRuntimeService, sessionId: string, question: string, name: string): Promise<string | null> {
  const wants = turns.get(sessionId)?.wants
  if (!wants) {
    return null
  }
  if (saidAlone(wants.said) && !sendsTo(wants.said, name)) {
    if (tellsAny(question, [wants.said])) {
      throw new LumaError('owner_only', '主人说了这件事只跟你说，不能告诉别的 Bot。你自己记着就行。')
    }
    return null
  }
  const { helper } = await firstBots(runtime.bots.list())
  if (onlyAsks(question) && botOfSession(runtime.bots, sessionId)?.id !== helper) {
    return null
  }
  // A letter brings no date along, and a Bot that runs a command to learn it stops to ask the owner first.
  return `主人这句的原话：「${wants.said.replace(/\s+/g, ' ').trim().slice(0, 300)}」\n今天是 ${todayText(new Date())}。`
}

export async function askBot(
  runtime: OrcaRuntimeService,
  input: { sessionId: string; bot: string; question: string }
): Promise<{ bot: string; told: boolean }> {
  const target = botOfAddress(runtime.bots.list(), input.bot.replace(/^bot:/i, ''))
  if (!target) {
    throw new LumaError('bot_not_found', runtime.bots.list().some((bot) => bot.name === input.bot) ? `不止一个叫「${input.bot}」，改用同伴名单里写的编号。` : `没有叫「${input.bot}」的 Bot。`)
  }
  if (botOfSession(runtime.bots, input.sessionId)?.id === target.id) {
    throw new LumaError('asks_itself', '这就是你自己。')
  }
  // Only this program says so, never the one that asks.
  const question = input.question.replace(/^\s*主人(?:交代|原话)[：:]\s*/, '')
  // Taken before anything is waited for: the owner may say the next thing meanwhile.
  const wants = turns.get(input.sessionId)?.wants ?? null
  const told = await toldFor(runtime, input.sessionId, question, target.name)
  notePassed(input.sessionId, target.id, told ? wants : null)
  await callAsChat(runtime, input.sessionId, 'orchestration.send', {
    to: `bot:${target.id}`,
    type: 'question',
    subject: told ? '主人交代一件事' : '问你一件事',
    body: told ? `${TOLD}${question}\n${told}` : question
  })
  if (told) {
    turns.get(input.sessionId)?.passed.push(question)
  }
  return { bot: target.name, told: told !== null }
}
