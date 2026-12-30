// 哪个 Bot 是哪个角色，由后台记着；主人自己传过图的没有角色，照旧显示那张图。
import { useEffect, useState } from 'react'
import type { Bot } from '../../../../shared/bot-types'
import { parseBotAvatar } from '../../../../shared/bot-avatar'
import type { LumaFace } from '../../../../shared/luma/faces'
import { useBotAvatarLook } from '@/components/bots/bot-avatar-image'
import { lumaFaces, useLumaFaces } from '../backend/luma-calls'
import { wasOldPicture } from './old-pictures'
import type { CubMood } from './LumaCub'

export type AvatarBot = Pick<Bot, 'id' | 'hostId' | 'name' | 'avatar' | 'avatarColor' | 'avatarOutfit'>
/** `null` while it is not known yet: an empty tile, never another Bot's face. */
export type LumaPic = { kind: 'face'; face: LumaFace } | { kind: 'image'; src: string } | null

export function useLumaPic(bot: AvatarBot): LumaPic {
  const faces = useLumaFaces().value?.faces
  const look = useBotAvatarLook(bot, 'large')
  const src = parseBotAvatar(bot.avatar)?.kind === 'upload' ? (look.src ?? null) : null
  const face = faces?.[bot.id]
  const unsure = faces !== undefined && !face && src !== null
  const [own, setOwn] = useState<string | null>(null)
  useEffect(() => {
    if (!unsure || !src) {
      return
    }
    let gone = false
    wasOldPicture(src).then(
      (old) => {
        if (old) {
          void lumaFaces.give(bot.id).catch(() => undefined)
        } else if (!gone) {
          setOwn(src)
        }
      },
      () => !gone && setOwn(src)
    )
    return () => {
      gone = true
    }
  }, [unsure, src, bot.id])
  return face ? { kind: 'face', face } : src && own === src ? { kind: 'image', src } : null
}

/** What its picture does: thinks while it works, and sits still the rest of the time. */
export const cubMood = (working: boolean, waiting: boolean, talking = false): CubMood =>
  talking ? 'speak' : waiting ? 'listen' : working ? 'work' : 'idle'
