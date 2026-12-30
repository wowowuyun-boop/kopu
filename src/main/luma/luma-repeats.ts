// What the owner has turned down: a Bot of its own for a kind of thing (luma-bot-offers.ts), or having it added to a Bot's
// duty (luma-own-duty.ts). Neither is brought up again.
import { readReferMarks } from '../../shared/luma/refer-marks'
import { besideOffer, declinedKinds } from './luma-bot-offers'
import { createLumaStore, type LumaStore } from './luma-store'

/** `offered`: offers of a Bot from before the owner's no was kept by itself. `bots`: by the Bot that asked. */
type RepeatState = { offered: string[]; bots: Record<string, { offered: string[] }> }
let store: LumaStore<RepeatState> | null = null
const repeatStore = (): LumaStore<RepeatState> =>
  (store ??= createLumaStore<RepeatState>('repeats', () => ({ offered: [], bots: {} })))

/** The specialists already offered or declined, which are not brought up again. */
export const repeatOffers = async (): Promise<string[]> => [
  ...new Set([...(await repeatStore().read()).offered, ...(await declinedKinds())])
]

/** Beside the owner's words to 全能王: what follows when they answer its question about a new Bot. */
export const besideRepeats = (said: string, sessionId: string): Promise<{ text: string; given: () => void } | null> => besideOffer(sessionId, said)

/** Kinds of thing the owner would not have in this Bot's duty. */
export const refusedBy = async (botId: string): Promise<readonly string[]> => (await repeatStore().read()).bots[botId]?.offered ?? []
export const noteRefused = (botId: string, kind: string): Promise<void> =>
  repeatStore().update((state) => {
    state.bots[botId] = { offered: [...new Set([...(state.bots[botId]?.offered ?? []), kind])] }
  })

/** A Bot brought back goes under another id. */
export const moveRepeats = (from: string, to: string): Promise<void> =>
  repeatStore().update((state) => {
    const refused = state.bots[from]
    if (refused && from !== to) {
      state.bots[to] = refused
      delete state.bots[from]
    }
  })

/** One written into the reply the old way counts as well. */
export async function noteOffer(reply: string): Promise<void> {
  const { make } = readReferMarks(reply)
  if (make) {
    await repeatStore().update((state) => {
      state.offered = [...new Set([...state.offered, make])]
    })
  }
}
