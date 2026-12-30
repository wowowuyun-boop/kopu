// Files and folders the owner has named or attached in a chat: with a Bot's own folder and the work folder, the
// only places the guard lets an agent change things in unasked. The guard reads this list itself (guard-core.mjs).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createLumaStore, lumaFolder, type LumaStore } from './luma-store'
import { pathsSaid } from './luma-words'

const KEPT = 500
const CHATS = 500
/** Each Bot's own: what the owner gave one is asked about again when another wants it. */
type GivenState = { bots: Record<string, string[]>; chats: Record<string, string> }
let store: LumaStore<GivenState> | null = null
const givenStore = (): LumaStore<GivenState> =>
  (store ??= createLumaStore<GivenState>('given', () => ({ bots: {}, chats: {} })))

/** Whose chat this is, so the guard inside it knows what it was given; a worker's is its Bot's. */
export async function noteChatOf(sessionId: string, botId: string): Promise<void> {
  if ((await givenStore().read()).chats[sessionId] !== botId) {
    await givenStore().update((state) => {
      state.chats = Object.fromEntries([...Object.entries(state.chats).filter(([id]) => id !== sessionId), [sessionId, botId]].slice(-CHATS))
    })
  }
}

/** Tells whenever a chat becomes known to be a Bot's, or a Bot is given something. */
export const watchGiven = (listener: () => void): (() => void) => givenStore().watch(listener)

/** Every chat known to be a Bot's, its helpers' among them. */
export const botsOfChats = async (): Promise<Record<string, string>> => (await givenStore().read()).chats

/** Written before the agent hears the message, so its first look is already allowed. */
export async function noteGiven(
  { sessionId, botId }: { sessionId: string; botId: string },
  text: string,
  attached: readonly string[]
): Promise<void> {
  forgetLooks(sessionId)
  await noteChatOf(sessionId, botId)
  const paths = [...pathsSaid(text, existsSync), ...attached].map((path) => resolve(path))
  const known = new Set((await givenStore().read()).bots[botId])
  if (paths.every((path) => known.has(path))) {
    return
  }
  await givenStore().update((state) => {
    state.bots[botId] = [...(state.bots[botId] ?? []).filter((path) => !paths.includes(path)), ...new Set(paths)].slice(-KEPT)
  })
}

const looksPath = (sessionId: string): string => join(lumaFolder(), 'looks', `${sessionId.replace(/[^\w.-]/g, '_')}.json`)

/** Where the owner said yes or no to changing what lies there. */
type Looks = { changes?: string[]; unchanged?: string[]; began?: number }

/** What lies inside that folder needs no second yes until they speak again. */
export const allowChange = (sessionId: string, place: string): void =>
  noteLook(sessionId, (kept) => ({ ...kept, changes: [...(kept.changes ?? []), place] }))
/** Until they speak again the same place is refused unasked, however it is tried. */
export const refuseChange = (sessionId: string, place: string): void =>
  noteLook(sessionId, (kept) => ({ ...kept, unchanged: [...(kept.unchanged ?? []), place] }))

/** The owner's answer to a question about a place, kept for the rest of this turn. */
export function noteAnswer(ask: { place?: string; change?: true; sessionId?: string | null }, allowed: boolean): void {
  if (ask.sessionId && ask.change && ask.place) {
    ;(allowed ? allowChange : refuseChange)(ask.sessionId, ask.place)
  }
}

function noteLook(sessionId: string, change: (kept: Looks) => Looks): void {
  const path = looksPath(sessionId)
  let kept: Looks = {}
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Written only here.
    kept = JSON.parse(readFileSync(path, 'utf8')) as Looks
  } catch {
    // The first yes of this turn.
  }
  mkdirSync(join(path, '..'), { recursive: true })
  // The time last: what is kept has the one from when the owner spoke.
  writeFileSync(path, JSON.stringify({ ...change(kept), at: Date.now() }))
}

/** The owner spoke: earlier yeses are over, and what the Bot made before is theirs now, not its own draft. */
export function forgetLooks(sessionId: string): void {
  const path = looksPath(sessionId)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify({ at: 0, began: Date.now() }))
}

/** Every answer about a place is over, while what the Bot itself began stays its own. */
export const forgetYeses = (sessionId: string): void =>
  noteLook(sessionId, ({ began }) => ({ ...(began === undefined ? {} : { began }) }))
