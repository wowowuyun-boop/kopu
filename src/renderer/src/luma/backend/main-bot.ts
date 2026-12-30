import { useEffect, useState } from 'react'
import type { Bot } from '../../../../shared/bot-types'
import { readLumaAbout } from './luma-calls'

/** The bot pinned first by default, as the backend names it. */
export function useLumaMainBot(bots: readonly Bot[]): Bot | null {
  const [id, setId] = useState<string | null>(null)
  const known = bots.map((bot) => bot.id).join('\n')
  useEffect(() => {
    let live = true
    readLumaAbout().then(
      ({ mainBotId }) => live && setId(mainBotId),
      (error: unknown) => console.warn('The main bot is not known yet:', error)
    )
    return () => {
      live = false
    }
    // A bot made or deleted can change which one it is.
  }, [known])
  return bots.find((bot) => bot.id === id) ?? null
}
