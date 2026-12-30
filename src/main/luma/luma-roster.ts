// Who else there is, told to each chat once and again only when it changes, beside a message rather than in
// the opening rules, so nothing already sent (and cached) is touched.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dutyOf } from '../../shared/luma/bot-duty'
import { botCommandName } from '../../shared/bot-roster'
import type { Bot } from '../../shared/bot-types'
import type { FirstBot } from '../../shared/luma/first-bots'
import { botHomeFolder } from '../bots/bot-home'
import { firstBots } from './luma-first-bots'
import { MAKING } from './luma-making'
import { createLumaStore, type LumaStore } from './luma-store'
import { todayText } from './luma-words'

const DUTY_CHARS = 40
const LISTED = 30
const CHATS_KEPT = 1_000

type ChatsState = { chats: Record<string, { roster?: string; day?: string; place?: string }> }
let store: LumaStore<ChatsState> | null = null
const chatsStore = (): LumaStore<ChatsState> =>
  (store ??= createLumaStore<ChatsState>('chats', () => ({ chats: {} })))

export const botDuty = (bot: Bot): Promise<string | null> =>
  readFile(join(botHomeFolder(bot), 'SOUL.md'), 'utf8').then(dutyOf, () => null)

type Listed = { id: string; name: string; duty: string | null; first?: FirstBot | null }

/** How a Bot's own duty is changed, which it may do itself at the owner's word (luma-own-duty.ts). */
const ownDuty = (name: string): string =>
  `主人亲口说以后你多管什么、不再管什么，就改自己的分工：orca luma bot edit --bot '${name}' --job '原来的照抄，只加上或去掉他说的那一样'，不用再问；改回去用 orca luma bot undo --bot '${name}'。只让你做一件事的不算。某类事他常找你，可以用 orca luma bot offer --kind '哪类事' 问他要不要算进来。`

export function rosterText(bots: readonly Listed[], self: string): string {
  const me = bots.find((bot) => bot.id === self)
  const others = bots.filter((bot) => bot.id !== self).slice(0, LISTED)
  const line = ({ duty, first }: Listed): string =>
    first === 'helper'
      ? '什么都能做'
      : first === 'maker'
        ? '现在没有专门的活'
        : duty === null
          ? '没限定职责'
          : duty.length > DUTY_CHARS
            ? `${duty.slice(0, DUTY_CHARS)}…`
            : duty
  const makes = bots.find((bot) => bot.first === 'helper')
  return [
    me?.duty
      ? `你主要管：${line(me)}。主人找你做别的，也照做。`
      : me?.first === 'helper'
        ? '你什么都能做。'
        : '你没有限定职责，什么都能做。',
    others.length > 0 ? `同伴：${others.map((bot) => `${bot.name}（${line(bot)}${botCommandName(bot, bots) === bot.id && bot.id !== bot.name ? `，命令里写它的编号 ${bot.id}` : ''}）`).join('；')}` : '现在没有别的 Bot。',
    ...(me?.first === 'helper'
      ? [MAKING]
      : [
          makes
            ? `建 Bot、改别的 Bot 归「${makes.name}」。规则、名字、介绍主人也能自己改：点聊天顶上的名字。`
            : '建 Bot、改规则、改名字由主人自己在界面里做：点聊天顶上的名字，或左栏的加号。',
          ...(me ? [ownDuty(botCommandName(me, bots))] : [])
        ])
  ].join('\n')
}

/** Today's date and the other Bots, as far as this chat has not heard them. */
export async function whoAndWhen(
  bots: readonly Bot[],
  chat: { sessionId: string; botId: string },
  now = new Date()
): Promise<{ text: string; given: () => void } | null> {
  const ids = await firstBots(bots)
  const text = rosterText(
    await Promise.all(
      bots.map(async (bot) => ({
        id: bot.id,
        name: bot.name,
        duty: await botDuty(bot),
        first: bot.id === ids.helper ? ('helper' as const) : bot.id === ids.maker ? ('maker' as const) : null
      }))
    ),
    chat.botId
  )
  const roster = createHash('sha256').update(text).digest('hex').slice(0, 12)
  const day = todayText(now)
  const had = (await chatsStore().read()).chats[chat.sessionId]
  const parts = [...(had?.day === day ? [] : [`今天是 ${day}。`]), ...(had?.roster === roster ? [] : [text])]
  return parts.length === 0
    ? null
    : {
        text: `[${parts.join('\n')}]`,
        given: () => {
          noteTold(chat.sessionId, { roster, day })
        }
      }
}

function noteTold(sessionId: string, facts: ChatsState['chats'][string]): void {
  void chatsStore()
    .update((state) => {
      const before = state.chats[sessionId]
      delete state.chats[sessionId]
      state.chats[sessionId] = { ...before, ...facts }
      const extra = Object.keys(state.chats).length - CHATS_KEPT
      Object.keys(state.chats).slice(0, Math.max(0, extra)).forEach((id) => delete state.chats[id])
    })
    .catch((error: unknown) => console.warn('[luma] chat facts not marked told', error))
}

/** Where it works and how far it may go, once and again whenever either changed. */
export async function wherePart(text: string, sessionId: string): Promise<{ text: string; given: () => void } | null> {
  const place = createHash('sha256').update(text).digest('hex').slice(0, 12)
  return (await chatsStore().read()).chats[sessionId]?.place === place ? null : { text, given: () => noteTold(sessionId, { place }) }
}

/** A conversation that lost its history hears them again. */
export function forgetTold(sessionId: string): void {
  void chatsStore()
    .update((state) => {
      delete state.chats[sessionId]
    })
    .catch((error: unknown) => console.warn('[luma] chat facts not forgotten', error))
}
