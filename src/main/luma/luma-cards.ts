// What the owner pressed on cards and answered to questions, kept so a restart or an old chat never offers it again.
// Only the owner's window writes here, one change at a time: of two presses at once the second is refused.
import type { LumaCardChange, LumaCardMark, LumaChatCards } from '../../shared/luma/views'
import { createLumaStore, type LumaStore } from './luma-store'

type CardsState = { chats: Record<string, LumaChatCards> }

const none = (): LumaChatCards => ({ cards: {}, decided: [] })
const blank = (): LumaCardMark => ({ rev: 0, picked: null, ticks: {} })

/** False: refused, because it was already pressed. */
export function changeCards(state: CardsState, change: LumaCardChange): boolean {
  const chat = Object.hasOwn(state.chats, change.sessionId) ? state.chats[change.sessionId]! : none()
  state.chats[change.sessionId] = chat
  if (change.do === 'decided') {
    if (chat.decided.some(({ item }) => item === change.item)) {
      return false
    }
    const { item, line, yes, at } = change
    chat.decided.push({ item, line, yes, at })
    return true
  }
  const card = Object.hasOwn(chat.cards, change.card) ? chat.cards[change.card]! : blank()
  if (change.do === 'tick') {
    card.ticks[change.item] = change.on
  } else if (card.rev !== change.rev) {
    return false
  } else if (change.do === 'pick') {
    card.rev += 1
    card.picked = { ...change.picked, sent: false, before: card.picked ? { ...card.picked, before: null } : null }
  } else if (!card.picked || card.picked.sent) {
    return false
  } else if (change.do === 'sent') {
    card.picked.sent = true
  } else {
    // It never went out, so it stands as it did before the press.
    card.rev += 1
    card.picked = card.picked.before
  }
  chat.cards[change.card] = card
  return true
}

let store: LumaStore<CardsState> | null = null
const cardsStore = (): LumaStore<CardsState> => (store ??= createLumaStore<CardsState>('cards', () => ({ chats: {} })))

export async function cardsOf(sessionId: string): Promise<LumaChatCards> {
  const { chats } = await cardsStore().read()
  return Object.hasOwn(chats, sessionId) ? chats[sessionId]! : none()
}

export const changeCard = (change: LumaCardChange): Promise<boolean> =>
  cardsStore().update((state) => changeCards(state, change))
