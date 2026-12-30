// What the window's own pages read: groups of Bots, unread counts, files made for the owner, and what was used.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type { LumaFile } from './luma-contract'

/** One tab above the list of Bots. Kept by the backend, not the window, so a later 「问整个组」 or shared material
 *  finds the same groups; fields a newer Lumako adds to one are kept. */
export type LumaGroup = {
  id: string
  name: string
  /** By Bot id. The window keeps each Bot in one group at most; nothing here depends on that. */
  bots: string[]
}
export const GROUP_NAME_CHARS = 12
export const GROUPS_MOST = 30

const id = () => z.string().min(1).max(200)
const name = () => z.string().trim().min(1).max(GROUP_NAME_CHARS)

export const LumaGroupChange = lazyZodSchema(() =>
  z.discriminatedUnion('do', [
    /** `bot`: goes into the new group at once. */
    z.object({ do: z.literal('add'), name: name(), bot: id().optional() }),
    z.object({ do: z.literal('rename'), group: id(), name: name() }),
    z.object({ do: z.literal('remove'), group: id() }),
    z.object({ do: z.literal('move'), group: id(), to: z.number().int().min(0) }),
    /** `group` null: in no group, so only 「全部」 shows it. */
    z.object({ do: z.literal('place'), bot: id(), group: id().nullable() })
  ])
)
export type LumaGroupChange = z.infer<typeof LumaGroupChange>

/** When the owner last looked at each Bot's chat, by Bot id. */
export const LumaUnreadRead = lazyZodSchema(() => z.object({ since: z.record(z.string().max(200), z.number()) }))

export type LumaMadeFile = Pick<LumaFile, 'id' | 'name' | 'kind' | 'path' | 'size' | 'exists' | 'at' | 'botId'> & {
  /** The chat it was handed over in; null when nobody noted it. */
  sessionId: string | null
}

/** One file made for the owner in a chat, by its exact path, and when. */
export type LumaChatFile = { path: string; at: number }

export const LumaFilePeek = lazyZodSchema(() => z.object({ path: z.string().min(1).max(1_000) }))
/** What a document or a table starts with, for its small picture. */
/** A chat stopped because its account ran out, as Orca sees it now. */
export type LumaLimit = {
  turnItemId: string
  /** With `turnItemId`, which stop is meant when the owner calls the wait off. */
  resetsAt: number
  /** When it goes on, or tries again. */
  at: number
  guessed: boolean
  state: 'scheduled' | 'cancelled' | 'failed' | 'off'
  /** It went on when the time came, and ran out again at once. */
  soon: boolean
}

/** Timed work Lumako stopped by itself, by automation id. */
export type LumaStoppedTimers = Record<string, { at: number; why: string }>

/** A chat whose account ran out, and that goes on by itself. */
export type LumaLimitWait = {
  botId: string
  who: string
  sessionId: string
  isHome: boolean
  /** Which stop is meant when the owner calls the wait off. */
  turnItemId: string
  resetsAt: number
  /** When it goes on, or tries again. */
  at: number
  /** Nobody knows when the account is back; `at` is the next try. */
  guessed: boolean
}

export type LumaPeek = { kind: 'page'; lines: string[] } | { kind: 'table'; rows: string[][] }

export const LumaBotRef = lazyZodSchema(() => z.object({ botId: id() }))
/** What one Bot's own files say, for the page about it. */
export type LumaBotCard = {
  purpose: string
  /** `line`: the whole line, by which it is forgotten. `alone`: told to this Bot only. */
  facts: { line: string; date: string | null; text: string; alone: boolean }[]
  /** Longer notes, by topic. */
  notes: { name: string; text: string }[]
}

/** One Bot asking another for the owner: one question, one answer. */
export type LumaExchange = {
  id: string
  /** The one asked; null when it is no longer known. */
  botId: string | null
  who: string
  question: string
  at: number
  answer: string | null
  answeredAt: number | null
  /** The owner was told that nothing came. */
  told?: true
  /** `thinking`: the other one is at it. `silent`: nothing came, and nobody is at it. */
  state: 'asking' | 'thinking' | 'answered' | 'silent'
}

/** One press on a card. */
export type LumaCardPicked = {
  /** What was picked, as the card says it. */
  said: string
  /** The owner's sentence that went to the Bot. */
  words: string
  ids: string[]
  at: number
  /** The Bot had already begun on the pick before this one. */
  late: boolean
}
export type LumaCardMark = {
  /** Goes up with every press, so a press made on an older look is refused. */
  rev: number
  picked: (LumaCardPicked & { sent: boolean; before: LumaCardMark['picked'] }) | null
  /** By item: ticked or cleared by the owner. An item not here is as the Bot wrote it. */
  ticks: Record<string, boolean>
}
/** A question of the software's own, once answered. `item`: the question in the chat's record. */
export type LumaDecided = { item: string; line: string; yes: boolean; at: number }
export type LumaChatCards = { cards: Record<string, LumaCardMark>; decided: LumaDecided[] }

const cardAt = { sessionId: id(), card: z.string().min(1).max(600) }
const rev = () => z.number().int().min(0)
export const LumaCardChange = lazyZodSchema(() =>
  z.discriminatedUnion('do', [
    z.object({
      do: z.literal('pick'),
      ...cardAt,
      rev: rev(),
      picked: z.object({
        said: z.string().min(1).max(4_000),
        words: z.string().min(1).max(6_000),
        ids: z.array(z.string().max(80)).max(30),
        at: z.number(),
        late: z.boolean()
      })
    }),
    /** It reached the Bot. */
    z.object({ do: z.literal('sent'), ...cardAt, rev: rev() }),
    /** It did not go out, so the card is as before. */
    z.object({ do: z.literal('unsent'), ...cardAt, rev: rev() }),
    z.object({ do: z.literal('tick'), ...cardAt, item: z.string().min(1).max(120), on: z.boolean() }),
    z.object({
      do: z.literal('decided'),
      sessionId: id(),
      item: z.string().min(1).max(600),
      line: z.string().min(1).max(1_000),
      yes: z.boolean(),
      at: z.number()
    })
  ])
)
export type LumaCardChange = z.infer<typeof LumaCardChange>

export type LumaUsageDay = {
  /** `2026-12-25`, this computer's day. */
  day: string
  /** Null: work whose Bot is no longer known. */
  botId: string | null
  /** Everything sent and answered, what DeepSeek had cached included. */
  tokens: number
  cached: number
}
export type LumaUsage = { days: LumaUsageDay[] }
export const USAGE_DAYS = 14

export type LumaBalance =
  | { state: 'ok'; enough: boolean; entries: { currency: string; total: number }[] }
  | { state: 'no-key' | 'refused' | 'failed' }
