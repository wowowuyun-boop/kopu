// What the owner told one Bot alone. Each such line carries a mark in that Bot's own MEMORY.md; the words are
// kept here too, so a line reworded by the nightly tidy-up, or copied into memory/, is still not found by others.
import {
  addBotMemoryFact,
  botMemoryChange,
  BOT_MEMORY_SOURCE_SEPARATOR
} from '../../shared/bot-memory-lines'
import { createLumaStore, type LumaStore } from './luma-store'
import { sharedPart } from './luma-words'

/** After a fact as Orca writes where it came from, which Tidy-up keeps word for word. */
export const ALONE_LABEL = '只跟我说'
const KEPT = 500
const SAME = 0.6

type Said = { botId: string; text: string; at: number }
/** `copies`: lines a Bot took over from another's memory, which only the first one speaks for. */
type PrivateState = { said: Said[]; copies: Said[] }
let store: LumaStore<PrivateState> | null = null
export const privateStore = (): LumaStore<PrivateState> =>
  (store ??= createLumaStore<PrivateState>('private', () => ({ said: [], copies: [] })))

export async function keepAlone(botId: string, texts: readonly string[], at: number): Promise<void> {
  await privateStore().update((state) => {
    const known = new Set(state.said.filter((entry) => entry.botId === botId).map((entry) => entry.text))
    const fresh = [...new Set(texts)].filter((text) => text.trim() && !known.has(text))
    state.said = [...state.said, ...fresh.map((text) => ({ botId, text, at }))].slice(-KEPT)
  })
}

export async function keepCopies(botId: string, texts: readonly string[], at: number): Promise<void> {
  await privateStore().update((state) => {
    state.copies = [...state.copies, ...texts.map((text) => ({ botId, text, at }))].slice(-KEPT)
  })
}

export async function copiesOf(botId: string): Promise<Set<string>> {
  return new Set((await privateStore().read()).copies.filter((entry) => entry.botId === botId).map((entry) => entry.text))
}

export async function saidAloneTo(botId: string): Promise<string[]> {
  return (await privateStore().read()).said.filter((entry) => entry.botId === botId).map((entry) => entry.text)
}

export const tellsAny = (text: string, alone: readonly string[]): boolean =>
  alone.some((said) => sharedPart(said, text) >= SAME)

/** MEMORY.md with one more fact and where it came from; as it was when it already states the fact. */
export function addFactFrom(text: string, fact: string, date: string, source: string | null): string {
  const next = addBotMemoryFact(text, fact, date)
  const line = botMemoryChange(text, next).added[0]?.line
  // Orca takes the mark out of a fact's own words, so it goes on after.
  return line && source ? next.replace(line, () => `${line}${BOT_MEMORY_SOURCE_SEPARATOR}${source}`) : next
}
