import { createContext, useContext } from 'react'
import type { LumaPlace } from './open-actions'

/** The bot whose chat this is, for whatever inside it opens something. */
export const LumaPlaceContext = createContext<LumaPlace | null>(null)

export function useLumaPlace(): LumaPlace {
  const place = useContext(LumaPlaceContext)
  if (!place) {
    throw new Error('No Luma place around this component')
  }
  return place
}
