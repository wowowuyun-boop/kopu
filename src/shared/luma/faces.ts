// Which of the five characters each Bot is, and in which color. How they look is drawn in one place only:
// src/renderer/src/luma/cub.
import type { FirstBot } from './first-bots'

export const FACE_WHO = ['shark', 'frog', 'axolotl', 'deer', 'oneeye'] as const
export type FaceWho = (typeof FACE_WHO)[number]
/** 0 is the character's own color; the rest are shared and told apart from one another and from those. */
export const FACE_COLORS = 9
export type LumaFace = { who: FaceWho; color: number }

const FIRST: Record<FirstBot, FaceWho> = { helper: 'shark', maker: 'frog' }
/** What a new Bot picks from; the other two stay with the Bots Luma comes with. */
const REST: readonly FaceWho[] = ['axolotl', 'deer', 'oneeye']

export const sameFace = (a: LumaFace, b: LumaFace): boolean => a.who === b.who && a.color === b.color
export const firstFace = (which: FirstBot): LumaFace => ({ who: FIRST[which], color: 0 })

/** The faces nobody has yet, in the order they are given out: each character in its own color, then each new
 *  color once, going round the characters, and only then colors again. */
export function freeFaces(used: readonly LumaFace[], count: number): LumaFace[] {
  const taken = [...used]
  const free: LumaFace[] = []
  while (free.length < count) {
    const times = (test: (face: LumaFace) => boolean): number => taken.filter(test).length
    const [best] = REST.flatMap((who) => Array.from({ length: FACE_COLORS }, (_, color): LumaFace => ({ who, color })))
      .map((face, order) => ({
        face,
        order,
        same: times((other) => sameFace(other, face)),
        // Its own color is nobody else's.
        color: face.color === 0 ? 0 : times((other) => other.color === face.color),
        who: times((other) => other.who === face.who)
      }))
      .toSorted((a, b) => a.same - b.same || Number(a.face.color > 0) - Number(b.face.color > 0) || a.color - b.color || a.who - b.who || a.order - b.order)
    taken.push(best!.face)
    free.push(best!.face)
  }
  return free
}
