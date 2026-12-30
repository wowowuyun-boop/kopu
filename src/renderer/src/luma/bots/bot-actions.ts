// 左栏和表单对 Bot 做的事，都走真实的后台接口。
import { toast } from 'sonner'
import { botErrorMessage } from '@/components/bots/bot-presentation'
import { openBotSession } from '@/components/bots/bot-session-open'
import { squareAvatarPng } from '@/components/bots/bot-avatar-upload'
import {
  createBot,
  openBotHomeTab,
  refreshBotHost,
  updateBot,
  uploadBotAvatar
} from '@/lib/bot-catalog'
import { callBotRpc } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import type { BotCreateParams } from '../../../../shared/rpc-contract/bots-params'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { LumaFace } from '../../../../shared/luma/faces'
import { lumaFaces, readBotCard, saveLumaDuty } from '../backend/luma-calls'
import { showLumaPage } from '../state/view'
import { formatLumaErrorWords } from './error-words'

/** Whatever failed, in words the owner can read: never leaks English codes or local paths. */
export function lumaErrorWords(error: unknown): string {
  return formatLumaErrorWords(error, botErrorMessage)
}

export function lumaError(error: unknown): void {
  console.error('[luma]', error)
  toast.error(lumaErrorWords(error))
}

/** Its first word, if it has none yet and somebody answers for it now. */
export const askHello = (bot: Bot): void =>
  void callBotRpc(bot, 'bots.kickoff.retry', { botId: bot.id }).catch((error: unknown) => console.warn('[luma] no hello', error))

export function openLumaBot(bot: Bot): void {
  showLumaPage({ kind: 'chat' })
  void openBotHomeTab(bot).catch(lumaError)
}

/** One of the bot's older or other chats, from search. */
export function openLumaChat(bot: Bot, sessionId: string): void {
  showLumaPage({ kind: 'chat' })
  openBotSession(bot, sessionId)
}

/** A fresh conversation with the same bot; the old one stays findable in search. */
export async function startLumaChat(bot: Bot): Promise<void> {
  showLumaPage({ kind: 'chat' })
  try {
    await callBotRpc(bot, 'bots.chat.reset', { botId: bot.id })
    await refreshBotHost(bot.hostId)
    await openBotHomeTab(bot)
  } catch (error) {
    lumaError(error)
  }
}

export type LumaBotDraft = {
  name: string
  purpose: string
  /** The owner's own file, when they picked one. */
  picture: Blob | null
  /** One of the five characters, when they picked another. */
  face: LumaFace | null
} & Pick<BotCreateParams, 'agent' | 'launch' | 'permissionMode'>

export async function uploadOwn(bot: Bot, picture: Blob): Promise<void> {
  await uploadBotAvatar(bot, await squareAvatarPng(picture))
  await lumaFaces.set(bot.id, null)
}

export async function createLumaBot(draft: LumaBotDraft): Promise<Bot> {
  const { name, purpose, picture, face, ...setup } = draft
  const bot = await createBot(LOCAL_EXECUTION_HOST_ID, {
    name: name.trim(),
    ...(purpose.trim() ? { seed: { purpose: purpose.trim() } } : {}),
    ...setup
  })
  if (picture) {
    // The bot exists by now, so a picture that fails to save is only a missing picture.
    await uploadOwn(bot, picture).catch(lumaError)
  } else if (face) {
    await lumaFaces.set(bot.id, face).catch(lumaError)
  }
  return bot
}

export async function saveLumaBot(bot: Bot, draft: LumaBotDraft, purpose: string): Promise<void> {
  const { name, picture, face, agent, launch, permissionMode } = draft
  const updates = {
    ...(name.trim() !== bot.name ? { name: name.trim() } : {}),
    ...(agent && agent !== bot.agent ? { agent } : {}),
    ...(launch ? { launch } : {}),
    ...(permissionMode && permissionMode !== bot.permissionMode ? { permissionMode } : {})
  }
  if (Object.keys(updates).length > 0) {
    await updateBot(bot, updates)
  }
  if (picture) {
    await uploadOwn(bot, picture)
  } else if (face) {
    await lumaFaces.set(bot.id, face)
  }
  if (draft.purpose.trim() !== purpose.trim()) {
    await saveLumaDuty(bot.id, draft.purpose.trim())
  }
}

export const readLumaPurpose = async (bot: Bot): Promise<string> => (await readBotCard(bot.id)).purpose
