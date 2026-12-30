// 每个 Bot 的技能和规则，还有聊天里刚建好的 Bot。几处同时看着同一份，改了一处别处马上跟着变。
import { useEffect, useSyncExternalStore } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { BotAgent } from '../../../../shared/bot-types'
import type { LumaBook, LumaBookChange, LumaMade } from '../../../../shared/luma/book'
import { LUMA_HOME } from './luma-calls'

type Seen = LumaBook | 'failed' | null
const books = new Map<string, Seen>()
const listeners = new Set<() => void>()
/** The newest read or change of each Bot: an older answer that comes late is not shown over it. */
const newest = new Map<string, number>()
let count = 0

const put = (botId: string, book: Seen): void => {
  books.set(botId, book)
  listeners.forEach((listener) => listener())
}

async function ask(botId: string, answer: () => Promise<LumaBook>): Promise<LumaBook> {
  const mine = ++count
  newest.set(botId, mine)
  const book = await answer()
  if (newest.get(botId) === mine) {
    put(botId, book)
  }
  return book
}

export const readBook = (botId: string): Promise<void> =>
  ask(botId, () => callRuntimeRpc<LumaBook>(LUMA_HOME, 'luma.book.read', { botId })).then(
    () => undefined,
    (error: unknown) => {
      console.error('[luma] skills and rules could not be read', error)
      if (!books.get(botId)) {
        put(botId, 'failed')
      }
    }
  )

/** Saved first, then shown; what fails is thrown for whoever asked. */
export const changeBook = (change: LumaBookChange): Promise<LumaBook> =>
  ask(change.botId, () => callRuntimeRpc<LumaBook>(LUMA_HOME, 'luma.book.change', change))

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** `again`: read anew whenever this changes, as its permission does, which the locked lines go by. */
export function useBook(botId: string, again = ''): Seen {
  useEffect(() => void readBook(botId), [botId, again])
  return useSyncExternalStore(subscribe, () => books.get(botId) ?? null)
}

export const lumaMade = {
  read: (id: string): Promise<LumaMade> => callRuntimeRpc<LumaMade>(LUMA_HOME, 'luma.bot.made', { id }),
  /** Owner clicks 「建立」: creates the Bot. */
  accept: (id: string, agent?: BotAgent): Promise<LumaMade> => callRuntimeRpc<LumaMade>(LUMA_HOME, 'luma.bot.accept', { id, agent }),
  /** Owner clicks 「不建」: collapses to 「没建」. */
  decline: (id: string): Promise<LumaMade> => callRuntimeRpc<LumaMade>(LUMA_HOME, 'luma.bot.decline', { id }),
  /** What bringing it back needs, kept before it is deleted. */
  keep: (id: string): Promise<unknown> => callRuntimeRpc(LUMA_HOME, 'luma.bot.keep', { id }),
  keepByBot: (botId: string): Promise<unknown> => callRuntimeRpc(LUMA_HOME, 'luma.bot.keep', { botId }),
  back: (id: string): Promise<LumaMade> => callRuntimeRpc<LumaMade>(LUMA_HOME, 'luma.bot.back', { id })
}
