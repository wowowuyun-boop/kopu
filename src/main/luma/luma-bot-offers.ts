// 全能王 proposing a Bot, and what the owner answered. It may propose one whenever it sees fit, as nothing is made before
// the owner presses 「建立」; what they turned down is kept here and not proposed again.
import type { Bot } from '../../shared/bot-types'
import { gistOf } from '../../shared/luma/bot-duty'
import type { LumaProposalWhy } from '../../shared/luma/book'
import { offerAnswer, sameKind, saysAnother, saysMake, type OfferWhy, type OfferWords } from '../../shared/luma/bot-when'
import { createLumaStore, LumaError, type LumaStore } from './luma-store'

type Offer = OfferWords & { why: OfferWhy; kind: string; bot: string | null; at: number; answer: 'yes' | 'no' | null }
type OfferState = {
  /** Legacy open offer cards in each chat. */
  open: Record<string, Offer>
  /** Kinds the owner wants no Bot of their own for. */
  declined: string[]
}
let store: LumaStore<OfferState> | null = null
export const offersStore = (): LumaStore<OfferState> =>
  (store ??= createLumaStore<OfferState>('bot-offers', () => ({ open: {}, declined: [] })))

export type Dutied = Pick<Bot, 'id' | 'name'> & { duty: string | null }
/** The Bot that has this sort of work already; one held to nothing has none of its own. */
export const whoHas = (bots: readonly Dutied[], ...words: readonly string[]): Dutied | null =>
  bots.find(({ name, duty }) => duty !== null && words.some((word) => sameKind(word, gistOf(duty)) || sameKind(word, name))) ?? null

/** One-shot notes written when the owner clicks 「不建」 on an ongoing/repeat/other proposal card, so 全能王 continues doing the work itself. */
const declineNotes = new Map<string, string>()

export async function declineKind(kind: string, sessionId?: string, note?: string): Promise<void> {
  if (kind.trim()) {
    await offersStore().update((state) => {
      if (!state.declined.some((one) => sameKind(one, kind))) {
        state.declined.push(kind)
      }
    })
  }
  if (sessionId && note) {
    declineNotes.set(sessionId, note)
    if (declineNotes.size > 200) {
      declineNotes.delete(declineNotes.keys().next().value ?? '')
    }
  }
}

export async function clearDeclinedKind(kind: string): Promise<void> {
  if (!kind.trim()) {
    return
  }
  await offersStore().update((state) => {
    state.declined = state.declined.filter((one) => !sameKind(one, kind))
  })
}

/** Whether 全能王 may show a 「建 Bot」 card: not for a kind turned down, unless the owner now asks for it. `like`: a Bot
 *  that seems to have this already. */
export async function mayPropose(
  input: {
    sessionId: string
    said: string
    name: string
    job: string
    why?: LumaProposalWhy
    kind?: string
    bot?: string
  },
  bots: readonly Dutied[]
): Promise<{ why: LumaProposalWhy; kind: string; existingBot: string | null; like: string | null }> {
  const { sessionId, said, name } = input
  // A duty written out in full names much in passing; its first sentence says what it is for.
  const job = gistOf(input.job)
  const order = saysMake(said) ? said : ordered.get(sessionId)?.said
  const named = input.bot ? (bots.find(({ name: botName }) => botName === input.bot) ?? null) : null
  const why: LumaProposalWhy =
    input.why === 'other'
      ? 'other'
      : order !== undefined
        ? 'asked'
        : input.why === 'repeat'
          ? 'repeat'
          : 'always'
  const kind = (input.kind ?? '').trim() || name.trim()

  if (why === 'other') {
    if (!named) {
      throw new LumaError('bot_not_found', `没有叫「${input.bot ?? ''}」的 Bot。--bot 写已经有的那个。`)
    }
  }
  // Only told of: whether there should be another is the owner's to say, on the card.
  const like = why === 'other' || (order !== undefined && saysAnother(order)) ? null : whoHas(bots, job, name, kind)

  const { declined } = await offersStore().read()
  if (why !== 'asked' && declined.some((one) => sameKind(one, kind) || sameKind(one, name) || sameKind(one, job))) {
    throw new LumaError(
      'said_no',
      why === 'other'
        ? `主人说过这类放进「${named!.name}」。直接用 orca luma ask 告诉它。`
        : '主人说过这类不用专门建，不再提。你直接做。'
    )
  }

  return { why, kind, existingBot: named?.name ?? null, like: like?.name ?? null }
}

/** Kinds the owner said no to. */
export const declinedKinds = async (): Promise<string[]> => (await offersStore().read()).declined

/** Chats where the owner ordered a Bot and has not got it yet: 全能王 may first have had to ask what it is for. */
const ordered = new Map<string, { said: string; asked: boolean }>()
const NEVER_MIND = /^(?:算了|不用了?|不要了?|先不|别建|没事)/
function hearOrder(sessionId: string, said: string): void {
  const before = ordered.get(sessionId)
  ordered.delete(sessionId)
  if (saysMake(said)) {
    ordered.set(sessionId, { said, asked: false })
  } else if (before && !before.asked && said.trim().length <= 60 && !NEVER_MIND.test(said.trim())) {
    ordered.set(sessionId, { ...before, asked: true })
  }
  if (ordered.size > 1_000) {
    ordered.delete(ordered.keys().next().value ?? '')
  }
}

/** The owner's next words, taken for the answer when they are one. Beside them goes what follows from it. */
export async function besideOffer(sessionId: string, said: string): Promise<{ text: string; given: () => void } | null> {
  const declinedNote = declineNotes.get(sessionId)
  if (declinedNote) {
    declineNotes.delete(sessionId)
    return { text: declinedNote, given: () => undefined }
  }
  hearOrder(sessionId, said)
  const open = (await offersStore().read()).open[sessionId]
  if (!open) {
    return null
  }
  const answer = saysMake(said) && !said.trim().startsWith(open.title) && !said.trim().startsWith(`改一下。${open.title}`) ? null : offerAnswer(open, said)
  await offersStore().update((state) => {
    const offer = state.open[sessionId]
    if (offer) {
      offer.answer = answer
    }
    if (answer === 'no' && !state.declined.some((one) => sameKind(one, open.kind))) {
      state.declined.push(open.kind)
    } else if (answer === 'yes') {
      state.declined = state.declined.filter((one) => !sameKind(one, open.kind))
    }
  })
  const text =
    answer === 'yes'
      ? `[主人点头了，要专门建一个（${open.kind}）。现在就用 orca luma bot make 出建 Bot 卡。]`
      : answer === 'no'
        ? open.bot
          ? `[主人要放进「${open.bot}」。把刚才那件事用 orca luma ask '${open.bot}' 告诉它，以后这类也一样，不再问。]`
          : `[主人不要专门建（${open.kind}）。把刚才那件事做了，以后这类都你来，不再提建 Bot。]`
        : null
  return text === null ? null : { text, given: () => undefined }
}

/** Clears any pending order after proposing. */
export function offerUsed(sessionId: string): Promise<void> {
  ordered.delete(sessionId)
  return offersStore().update((state) => {
    delete state.open[sessionId]
  })
}
