// A Bot's duty is the owner's to change: by telling 全能王, by the form, or by telling the Bot itself (「以后你也帮我写程序」).
// When the last is allowed is held to here, by the owner's own words, whatever a model, a page or another Bot makes of it.
// It is done at once: they said it themselves, are told what changed, and can take it back. A Bot may also ask whether a
// kind of thing should be part of its duty; what the owner turned down is not asked again.
import { botCommandName } from '../../shared/bot-roster'
import type { Bot } from '../../shared/bot-types'
import { offerAnswer, offerCard, sameKind, saysDuty, type OfferWords } from '../../shared/luma/bot-when'
import { turnOf } from './luma-mail'
import { noteRefused, refusedBy } from './luma-repeats'
import { botDuty } from './luma-roster'
import { createLumaStore, LumaError, type LumaStore } from './luma-store'

type Offer = OfferWords & { kind: string; turn: number }
type OfferState = { /** The newest question in each chat. */ open: Record<string, Offer> }
let store: LumaStore<OfferState> | null = null
const offersStore = (): LumaStore<OfferState> => (store ??= createLumaStore<OfferState>('duty-offers', () => ({ open: {} })))
const KEPT = 200

/** What the owner said to that question last, and in which turn. */
const answers = new Map<string, { turn: number; yes: boolean }>()

/** Throws, saying what to do instead, unless the owner's own words this turn are about what the Bot does from now on. */
export function checkOwnChange(sessionId: string): void {
  const turn = turnOf(sessionId)
  const answer = answers.get(sessionId)
  // The answer repeats the question, which speaks of the duty whatever was said to it.
  if (turn?.opener !== 'owner' || !(answer?.turn === turn.count ? answer.yes : saysDuty(turn.said))) {
    throw new LumaError('not_asked', '主人这句是要你做事，不是改你的分工。直接把事做完，不提分工。')
  }
}

/** A card that asks whether a kind of thing should be part of this Bot's duty. */
export async function askToTake(
  bot: Bot,
  input: { sessionId: string; kind: string }
): Promise<{ card: string }> {
  const { sessionId, kind } = input
  const turn = turnOf(sessionId)
  if (turn?.opener !== 'owner') {
    throw new LumaError('owner_not_asked', '只有主人正跟你说话时才能问。')
  }
  const duty = await botDuty(bot)
  if (duty === null || sameKind(kind, duty)) {
    throw new LumaError('is_mine', '这本来就是你做的，不用问。')
  }
  if ((await refusedBy(bot.id)).some((one) => sameKind(one, kind))) {
    throw new LumaError('refused', '主人说过这类不用算进你的分工，不再提。直接做。')
  }
  const words: OfferWords = { title: `要不要把「${kind}」也算进我的分工？`, yes: '算进去', no: '不用' }
  await offersStore().update((state) => {
    delete state.open[sessionId]
    state.open[sessionId] = { ...words, kind, turn: turn.count }
    const extra = Object.keys(state.open).length - KEPT
    Object.keys(state.open).slice(0, Math.max(0, extra)).forEach((id) => delete state.open[id])
  })
  return { card: offerCard(words) }
}

/** The owner's answer to that question: pressed at any time, typed only right after it. */
async function besideOffer(sessionId: string, said: string, bot: Pick<Bot, 'id' | 'name'>, duty: string): Promise<string | null> {
  const open = (await offersStore().read()).open[sessionId]
  if (!open) {
    return null
  }
  const count = turnOf(sessionId)?.count ?? 0
  const pressed = said.trim().replace(/^改一下。/, '').startsWith(open.title)
  const answer = pressed || count === open.turn + 1 ? offerAnswer(open, said) : null
  if (!answer) {
    return null
  }
  await offersStore().update((state) => {
    delete state.open[sessionId]
  })
  answers.delete(sessionId)
  answers.set(sessionId, { turn: count, yes: answer === 'yes' })
  if (answers.size > 1_000) {
    answers.delete(answers.keys().next().value ?? '')
  }
  if (answer === 'no') {
    await noteRefused(bot.id, open.kind)
    return `[主人说不用把「${open.kind}」算进你的分工。以后这类事他找你还是照做，不再提这个。]`
  }
  return `[主人同意把「${open.kind}」算进你的分工。现在运行 orca luma bot edit --bot '${botCommandName(bot)}' --job '${duty}、${open.kind}'，成了简短说一声。]`
}

/** Beside the owner's words to a Bot with a duty: what follows when they answer its question about it. */
export async function besideOwnDuty(
  said: string,
  sessionId: string,
  bot: Pick<Bot, 'id' | 'name'> & { duty: string | null }
): Promise<{ text: string; given: () => void } | null> {
  const { duty } = bot
  if (duty === null) {
    return null
  }
  const answered = await besideOffer(sessionId, said, bot, duty)
  return answered === null ? null : { text: answered, given: () => undefined }
}
