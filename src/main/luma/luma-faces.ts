// Which character each Bot is, kept so it never changes when another Bot comes or goes. Beside the Bots' own
// records, not in them: whatever picture a Bot had there stays as it was.
import { parseBotAvatar } from '../../shared/bot-avatar'
import type { Bot } from '../../shared/bot-types'
import { firstFace, freeFaces, type LumaFace } from '../../shared/luma/faces'
import type { FirstBot } from '../../shared/luma/first-bots'
import { firstBots } from './luma-first-bots'
import { createLumaStore, type LumaStore } from './luma-store'

type FacesState = { faces: Record<string, LumaFace> }
let store: LumaStore<FacesState> | null = null
const facesStore = (): LumaStore<FacesState> =>
  (store ??= createLumaStore<FacesState>('faces', () => ({ faces: {} })))

type Pictured = Pick<Bot, 'id' | 'avatar' | 'createdAt'>

/** The faces as they should be: each Bot keeps its own, one without gets the next free, a gone one gives its
 *  back. A Bot with an uploaded picture is left alone until the interface says that picture was Luma's. */
export function facesFor(
  faces: Readonly<Record<string, LumaFace>>,
  bots: readonly Pictured[],
  first: Record<FirstBot, string | null>,
  give: readonly string[] = []
): Record<string, LumaFace> {
  const next = Object.fromEntries(Object.entries(faces).filter(([id]) => bots.some((bot) => bot.id === id)))
  const bare = bots
    .filter((bot) => !next[bot.id] && (give.includes(bot.id) || parseBotAvatar(bot.avatar)?.kind !== 'upload'))
    .toSorted((a, b) => a.createdAt - b.createdAt)
  for (const { id } of bare) {
    const which = id === first.helper ? 'helper' : id === first.maker ? 'maker' : null
    next[id] = which ? firstFace(which) : freeFaces(Object.values(next), 1)[0]!
  }
  return next
}

async function settle(bots: readonly Pictured[], give: readonly string[] = []): Promise<Record<string, LumaFace>> {
  const [{ faces }, first] = [await facesStore().read(), await firstBots(bots)]
  const same = JSON.stringify(facesFor(faces, bots, first, give)) === JSON.stringify(faces)
  return same
    ? faces
    : facesStore().update((state) => {
        state.faces = facesFor(state.faces, bots, first, give)
        return state.faces
      })
}

export const lumaFacesOf = (bots: readonly Pictured[]): Promise<Record<string, LumaFace>> => settle(bots)
export const giveFace = async (bots: readonly Pictured[], botId: string): Promise<void> => void (await settle(bots, [botId]))

/** `null`: the owner gave it a picture of their own. */
export async function setFace(botId: string, face: LumaFace | null): Promise<void> {
  await facesStore().update((state) => {
    if (face) {
      state.faces[botId] = face
    } else {
      delete state.faces[botId]
    }
  })
}
