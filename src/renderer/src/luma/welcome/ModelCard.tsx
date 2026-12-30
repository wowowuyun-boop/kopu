// Above the box while nothing answers for this Bot yet: the key, or an account, put in right there. Words sent meanwhile
// stay in the box and point here.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { updateBot } from '@/lib/bot-catalog'
import type { Bot } from '../../../../shared/bot-types'
import { KEYS_CHANGED, lumaKeys, lumaServices } from '../backend/luma-calls'
import { askHello, lumaError } from '../bots/bot-actions'
import { Accounts } from '../pages/Accounts'
import { usePicksNetwork } from '../state/edition'

export type ModelNeed = {
  needed: boolean
  card: RefObject<HTMLElement | null>
  /** Somebody answers now; settles once this Bot is on them. */
  ready: (agent: 'codex' | 'antigravity' | 'dsh' | 'claude') => Promise<void>
  point: () => void
}

/** Only a key for the selected provider makes this bot ready. */
export function useModelNeed(bot: Bot): ModelNeed {
  const asks = usePicksNetwork() && (bot.agent === 'dsh' || bot.agent === 'claude')
  const [saved, setSaved] = useState(true)
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!asks) {
      return
    }
    let live = true
    const look = (): void => {
      const readServices = lumaServices?.list
        ? lumaServices.list().catch(() => [])
        : Promise.resolve([])
      void Promise.all([lumaKeys.list().catch(() => []), readServices]).then(
        ([keys, services]) =>
          live &&
          setSaved(
            bot.agent === 'claude' ? keys.some(key => key.provider === 'claude' && (key.mode === 'account' ? key.loggedIn : key.saved)) :
              keys.some(key => key.provider === 'deepseek' && key.saved) ||
              services.some((service) => service.hasKey && service.models.length > 0)
          ),
        () => {}
      )
    }
    look()
    window.addEventListener(KEYS_CHANGED, look)
    return () => {
      live = false
      window.removeEventListener(KEYS_CHANGED, look)
    }
  }, [asks, bot.agent])
  const ready = useCallback(
    async (agent: 'codex' | 'antigravity' | 'dsh' | 'claude'): Promise<void> => {
      if (agent === bot.agent) {
        setSaved(true)
      } else {
        await updateBot(bot, { agent })
      }
      askHello(bot)
    },
    [bot]
  )
  const point = useCallback(() => {
    // After the press itself, which would take the focus back.
    setTimeout(() => card.current?.querySelector<HTMLElement>('input, button')?.focus(), 0)
  }, [])
  return { needed: asks && !saved, card, ready, point }
}

export function ModelCard({ need }: { need: ModelNeed }): React.JSX.Element {
  return (
    <section ref={need.card} className="lm-set-card mb-3" style={{ maxHeight: 'calc(100dvh - 14rem)', overflowY: 'auto', padding: '14px 18px', background: 'var(--lm-page)', border: '1px solid var(--lm-edge)' }} aria-label="连接模型">
      <b>连接模型</b>
      <p className="text-sm">选择一种连接方式，使用个人账号登录后即可开始对话。</p>
      <Accounts onReady={(agent) => void need.ready(agent).catch(lumaError)} />
    </section>
  )
}
