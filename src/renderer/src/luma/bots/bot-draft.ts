// Bot 设置页上改到一半的东西：离开又回来还在，直到保存或者取消。
import type { AgentChatPermissionMode } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import type { BotAgent } from '../../../../shared/bot-types'
import type { LumaPic } from '../cub/use-faces'

export type FaceChoice = { pic: NonNullable<LumaPic>; blob?: Blob }

export type BotDraft = {
  name: string
  purpose: string
  /** Null: the picture it has, or for a new Bot the first free one. */
  face: FaceChoice | null
  agent: BotAgent | undefined
  model: string | undefined
  effort: string | undefined
  mode: AgentChatPermissionMode | undefined
}

const kept = new Map<string, BotDraft>()

/** By Bot id; a new Bot's waits under `new`. */
export const keptDraft = (key: string): BotDraft | undefined => kept.get(key)
export function keepDraft(key: string, draft: BotDraft | null): void {
  if (draft) {
    kept.set(key, draft)
  } else {
    kept.delete(key)
  }
}

export const sameDraft = (a: BotDraft, b: BotDraft): boolean =>
  a.name.trim() === b.name.trim() &&
  a.purpose.trim() === b.purpose.trim() &&
  a.face === b.face &&
  a.agent === b.agent &&
  a.model === b.model &&
  a.effort === b.effort &&
  a.mode === b.mode
