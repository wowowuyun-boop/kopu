// What a Bot keeps count of for its owner: spending, weight, words, things to tick off. One matter is one record that
// goes on for as long as it is needed. The same types go to the window that will draw it.
import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import type { Per } from './days'

/** How a matter's entries make a total. `sum`: added up. `latest`: the newest one counts. `count`: how many there are.
 *  `tick`: how many are done. Only the first two have numbers. */
export const TALLY_HOWS = ['sum', 'latest', 'count', 'tick'] as const
export type TallyHow = (typeof TALLY_HOWS)[number]
export const hasNumbers = (how: TallyHow): boolean => how === 'sum' || how === 'latest'

/** The dashboard comes up by itself at this many entries of one matter. */
export const TALLY_OPENS_AT = 3
export const TALLY_ITEMS_AT_ONCE = 40

/** Where an entry or a change comes from. The sentence is what Lumako itself heard the owner say, not a Bot's retelling. */
export type TallySource = {
  /** Null: pressed in the window. */
  said: string | null
  /** The day the owner said it. */
  day: string
  at: number
  sessionId: string | null
  /** What it was read from, where the owner had it noted down without saying it themselves: 「发票照片」. */
  from?: string
}
export type TallyFacts = {
  name: string
  /** As plain digits, `28.5`; null in a matter without numbers. */
  num: string | null
  kind: string | null
  /** The day it counts for. */
  day: string
  /** The day it was ticked off. */
  done: string | null
}
export type TallyEntry = TallyFacts & {
  id: string
  source: TallySource
  /** Taken back; still here, so it can come again. */
  gone: TallySource | null
  /** What it was before each change, oldest first, and what changed it. */
  was: (TallyFacts & { by: TallySource })[]
  /** Said for this Bot alone. */
  alone?: true
}
export type TallyLimit = { num: string; per: Per; source: TallySource }
export type TallyMatter = {
  id: string
  botId: string
  name: string
  how: TallyHow
  unit: string | null
  limit: TallyLimit | null
  madeAt: number
  /** When the dashboard first came up by itself, and when the owner closed it. */
  openedAt: number | null
  closedAt: number | null
  entries: TallyEntry[]
}

const id = () => z.string().min(1).max(200)
const line = (max: number) => z.string().trim().min(1).max(max)
const entryId = () => z.string().trim().regex(/^T\d{1,9}$/i, '编号是 T 加数字，比如 T3')
const from = () => line(60).optional()

const cell = (max: number) => z.string().trim().max(max)
const item = () => z.object({ name: cell(60), num: cell(40).optional(), kind: cell(12).optional(), day: cell(20).optional() })

/** What a Bot may do to its own record. */
export const LumaTallyWrite = lazyZodSchema(() =>
  z.discriminatedUnion('do', [
    z.object({
      do: z.literal('add'),
      callerSessionId: id(),
      matter: line(20),
      items: z.array(item()).min(1).max(TALLY_ITEMS_AT_ONCE),
      /** The first of its matter. */
      fresh: z.object({ how: z.enum(TALLY_HOWS), /** Like one there is, and still another matter. */ apart: z.boolean().optional() }).optional(),
      unit: line(8).optional(),
      from: from(),
      /** The very same entry twice in one sentence is meant. */
      again: z.boolean().optional()
    }),
    z.object({
      do: z.literal('change'),
      callerSessionId: id(),
      id: entryId(),
      name: cell(60).optional(),
      num: cell(40).optional(),
      kind: cell(12).optional(),
      day: cell(20).optional(),
      done: z.boolean().optional(),
      from: from()
    }),
    z.object({
      do: z.enum(['undo', 'back', 'unchange']),
      callerSessionId: id(),
      ids: z.array(entryId()).min(1).max(TALLY_ITEMS_AT_ONCE)
    }),
    z.object({
      do: z.literal('set'),
      callerSessionId: id(),
      matter: line(20),
      name: line(20).optional(),
      how: z.enum(TALLY_HOWS).optional(),
      unit: line(8).optional(),
      /** `none` takes it off. */
      limit: line(40).optional(),
      per: z.enum(['day', 'week', 'month']).optional(),
      from: from()
    })
  ])
)
export const TALLY_BY = ['day', 'week', 'month', 'kind'] as const
/** A question about a record: any Bot's, its own when none is named. */
export const LumaTallyLook = lazyZodSchema(() =>
  z.object({
    callerSessionId: id(),
    show: z.enum(['sum', 'list']),
    bot: line(100).optional(),
    matter: line(20).optional(),
    when: line(40).optional(),
    kind: line(12).optional(),
    find: line(40).optional(),
    by: z.enum(TALLY_BY).optional()
  })
)
/** For the window: one Bot's records, whole. */
export const LumaTallyRead = lazyZodSchema(() => z.object({ botId: id() }))
/** The owner's own press in the window. */
export const LumaTallyPress = lazyZodSchema(() =>
  z.discriminatedUnion('do', [
    z.object({ do: z.enum(['undo', 'back']), botId: id(), id: entryId() }),
    z.object({ do: z.literal('tick'), botId: id(), id: entryId(), done: z.boolean() }),
    /** `opened` answers whether this window is the one to bring it up: true once, and never after `closed`. */
    z.object({ do: z.enum(['opened', 'closed']), botId: id(), matter: id() })
  ])
)
export type LumaTallyWrite = z.infer<typeof LumaTallyWrite>
export type LumaTallyLook = z.infer<typeof LumaTallyLook>
export type LumaTallyPress = z.infer<typeof LumaTallyPress>
