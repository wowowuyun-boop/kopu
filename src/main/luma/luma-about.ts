// What Luma says about itself: its version, where the owner's things are, and which Bot is the main one.
import { join } from 'node:path'
import type { LumaAbout } from '../../shared/luma/luma-contract'
import type { Bot } from '../../shared/bot-types'

export const LUMA_VERSION = process.env.LUMA_MODE === 'public' ? (process.env.LUMA_VERSION ?? '0.1.0-test4') : '1.0.0'

/** The main Bot is the first one made; when that is deleted, the next takes its place. */
export const mainBotOf = (bots: readonly Pick<Bot, 'id' | 'createdAt'>[]): string | null =>
  bots.toSorted((a, b) => a.createdAt - b.createdAt)[0]?.id ?? null

export const lumaAbout = (
  root: string,
  bots: readonly Pick<Bot, 'id' | 'createdAt'>[],
  makerBotId: string | null
): LumaAbout => ({
  version: LUMA_VERSION,
  dataFolder: root,
  logsFolder: join(root, 'diagnostics'),
  mainBotId: mainBotOf(bots),
  makerBotId
})
