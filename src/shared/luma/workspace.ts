// The folder a Bot works in, and how far it may go: said in one place for the window and the backend.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

/** `work`: free inside the workspace, asks for everything past it. `all`: as Orca itself, asks only before paying
 *  and before an app is connected. */
export const LUMA_LEVELS = ['ask', 'work', 'all'] as const
export type LumaLevel = (typeof LUMA_LEVELS)[number]

export type LumaPlace = {
  path: string | null
  name: string
  /** Lumako's own choice, not the owner's. */
  usual: boolean
  /** `gone`: not there, or it can not be opened; nothing else is used instead. */
  state: 'ready' | 'gone'
  /** Work is under way in the folder of before; the new one holds once that is done. */
  waiting: boolean
  level: LumaLevel
}

const id = () => z.string().min(1).max(200)
export const LumaPlaceOf = lazyZodSchema(() => z.object({ botId: id() }))
/** `path` null: back to the usual one. `sure`: the owner read the warning about such a place. */
export const LumaPlaceMove = lazyZodSchema(() =>
  z.object({ botId: id(), path: z.string().min(1).max(1_000).nullable(), sure: z.boolean().optional() })
)
export const LumaPlaceLevel = lazyZodSchema(() =>
  z.object({ botId: id(), level: z.enum(LUMA_LEVELS) })
)
/** `warning`: nothing was changed; the owner is asked about it first. */
export type LumaPlaceMoved = { place: LumaPlace; warning: string | null }
