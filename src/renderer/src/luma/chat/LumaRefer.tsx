// 回答下面的按钮：打开刚建好、刚改好的 Bot，或者去建一个。把话转给别的 Bot 的按钮先拿掉了，后台的 luma.refer 还在。
import { useState } from 'react'
import { useBots } from '@/lib/bot-catalog'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { Bot } from '../../../../shared/bot-types'
import { readLumaAbout, referToBot } from '../backend/luma-calls'
import { lumaError, openLumaBot } from '../bots/bot-actions'
import { openNewBotModal } from '../state/view'

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

export function LumaRefer({
  make,
  open
}: {
  make: string | null
  open: readonly string[]
}): React.JSX.Element | null {
  const bots = useBots().filter((bot) => bot.hostId === LOCAL_EXECUTION_HOST_ID)
  const [sent, setSent] = useState(false)
  // Only Bots there are: a name the model made up gets no button.
  const shown = open.flatMap((name) => bots.find((bot) => same(bot.name, name)) ?? [])
  const wanted = make && !bots.some((bot) => same(bot.name, make)) ? make : null
  const pass = async (bot: Bot, words: string): Promise<void> => {
    setSent(true)
    try {
      await referToBot(bot.id, words)
      openLumaBot(bot)
    } catch (error) {
      setSent(false)
      lumaError(error)
    }
  }
  /** The Bot that makes others takes it from here; without it, the owner's own form. */
  const makeOne = async (name: string): Promise<void> => {
    const { makerBotId } = await readLumaAbout().catch(() => ({ makerBotId: null }))
    const maker = bots.find((bot) => bot.id === makerBotId)
    if (maker) {
      await pass(maker, `给我建一个「${name}」`)
    } else {
      openNewBotModal({ name })
    }
  }
  if (!wanted && shown.length === 0) {
    return null
  }
  return (
    <div className="lm-two">
      {shown.map((bot) => (
        <button key={bot.id} type="button" className="lm-big" onClick={() => openLumaBot(bot)}>
          打开{bot.name}
        </button>
      ))}
      {wanted ? (
        <button
          type="button"
          className="lm-big"
          disabled={sent}
          onClick={() => void makeOne(wanted)}
        >
          新建「{wanted}」
        </button>
      ) : null}
    </div>
  )
}
