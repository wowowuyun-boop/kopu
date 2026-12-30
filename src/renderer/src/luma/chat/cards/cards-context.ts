import { createContext } from 'react'
import type { LumaCardPicked, LumaChatCards } from '../../../../../shared/luma/views'

export type LumaCardsHere = {
  /** Null: not known yet what was pressed. */
  marks: LumaChatCards | null
  /** Sends the owner's sentence, once; false when it did not go out or was pressed already. `send`: another way out than the chat's own. */
  pick: (card: string, rev: number, picked: LumaCardPicked, send?: () => Promise<boolean>) => Promise<boolean>
  tick: (card: string, item: string, on: boolean) => Promise<unknown>
  /** Whether the Bot has begun on this sentence of the owner's. */
  begun: (words: string) => boolean
}
export const LumaCardsContext = createContext<LumaCardsHere | null>(null)
