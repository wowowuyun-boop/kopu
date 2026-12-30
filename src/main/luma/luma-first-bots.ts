// Luma's own two Bots, made once: on a new install, and added to an older one without moving anything there.
// What was made is noted beside the Bots, so one the owner deletes stays deleted.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isStarterSoul } from '../../shared/bot-soul'
import type { Bot, BotAgent } from '../../shared/bot-types'
import { FIRST_BOT_NAMES, firstBotSoul, withoutOldLines, type FirstBot } from '../../shared/luma/first-bots'
import { botHomeFolder } from '../bots/bot-home'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { firstFace } from '../../shared/luma/faces'
import { setFace } from './luma-faces'
import { saveSoul } from './luma-soul'
import { createLumaStore, type LumaStore } from './luma-store'

/** The account every new Bot starts on until the owner picks another. */
export const FIRST_AGENT: BotAgent = 'dsh'

/** `renewed`: how far each Bot's SOUL.md has been gone through for old lines of ours. */
type MadeState = { made: Partial<Record<FirstBot, string>>; renewed?: Record<string, number> }
/** One more whenever OLD_LINES grows: each SOUL.md is gone through once for it, so a line put back by hand stays. */
const RENEWAL = 2
const stores = new Map<string, LumaStore<MadeState>>()
const madeStore = (folder = join(getProfileUserDataPath(), 'bots')): LumaStore<MadeState> => {
  const store =
    stores.get(folder) ?? createLumaStore<MadeState>('.luma-first-bots', () => ({ made: {} }), () => folder)
  stores.set(folder, store)
  return store
}

/** Which Bot is which; null once deleted, or before it is made. */
export async function firstBots(bots: readonly Pick<Bot, 'id'>[]): Promise<Record<FirstBot, string | null>> {
  const { made } = await madeStore().read()
  const there = (id: string | undefined): string | null => (id && bots.some((bot) => bot.id === id) ? id : null)
  return { helper: there(made.helper), maker: there(made.maker) }
}

const soulOf = (bot: Pick<Bot, 'folder'>): Promise<string> =>
  readFile(join(botHomeFolder(bot), 'SOUL.md'), 'utf8').catch(() => '')

/** Takes out what we once wrote into a SOUL.md and has since gone from Lumako, once for each Bot; the old one is kept
 *  to go back to. */
export async function renewSouls(runtime: Pick<OrcaRuntimeService, 'bots'>, store = madeStore()): Promise<string[]> {
  const renewed: string[] = []
  const done = (await store.read()).renewed ?? {}
  const bots = runtime.bots.list().filter(({ id }) => (done[id] ?? 0) < RENEWAL)
  for (const bot of bots) {
    const soul = await soulOf(bot)
    const next = withoutOldLines(soul)
    if (next !== soul) {
      await saveSoul(bot, next)
      renewed.push(bot.id)
    }
  }
  if (bots.length > 0) {
    await store.update((state) => {
      state.renewed = { ...state.renewed, ...Object.fromEntries(bots.map(({ id }) => [id, RENEWAL])) }
    })
  }
  return renewed
}

export async function makeFirstBots(
  runtime: Pick<OrcaRuntimeService, 'bots'>,
  now = Date.now(),
  store = madeStore()
): Promise<FirstBot[]> {
  const before = [...runtime.bots.list()]
  const oldest = Math.min(...before.map((bot) => bot.createdAt))
  const added: FirstBot[] = []
  for (const [index, which] of (['helper', 'maker'] as const).entries()) {
    const known = (await store.read()).made[which]
    let bot = known ? runtime.bots.list().find((entry) => entry.id === known) : undefined
    // 运维's work is 全能王's now: one there stays, none is made any more.
    if ((known && !bot) || (which === 'maker' && !bot)) {
      continue
    }
    if (!bot) {
      const name = process.env.LUMA_MODE === 'public' ? 'Kopu' : FIRST_BOT_NAMES[which]
      // One this made just before a stop, with nothing written in it yet, is taken up rather than doubled.
      const started = before.find((entry) => entry.name === name)
      bot =
        started && isStarterSoul(await soulOf(started))
          ? started
          : await runtime.bots.create(
              { name, agent: FIRST_AGENT },
              // Beside older Bots these count as made right after the first, so they join at the end of the list.
              { createdAt: before.length > 0 ? oldest + 1 + index : now + index }
            )
      const { id } = bot
      await store.update((state) => {
        state.made[which] = id
      })
      // The interface may have been handed a face for it already, before it was known which one this is.
      await setFace(id, firstFace(which))
      added.push(which)
    }
    if (isStarterSoul(await soulOf(bot))) {
      await saveSoul(bot, firstBotSoul(which, bot.name))
    }
  }
  return added
}
