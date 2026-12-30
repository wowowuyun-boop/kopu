// 左栏每个 Bot 的一句话、最近聊天时间，和是不是有事等主人；都从后台的 bots.chatTree 读。
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { botRefKey, callBotRpc, type BotRef } from '@/lib/bot-hosts'
import { onBotsChanged } from '@/lib/bots-changed-window-event'
import type { BotChatTreeChat, BotChatTreeRead } from '../../../../shared/bots/bot-chat-tree'
import { BOT_WORK_KINDS } from '../../../../shared/bots/bot-change-scope'
import { markdownPlainText } from '../../../../shared/markdown/markdown-plain-text'
import type { Bot } from '../../../../shared/bot-types'
import { cardsInLine } from '../../../../shared/luma/cards/card-text'
import { readReferMarks } from '../../../../shared/luma/refer-marks'
import { listWords } from './list-words'

export type LumaBotLine = {
  text: string | null
  at: number
  waiting: boolean
  working: boolean
  /** They have talked before, though the newest chat may still be empty. */
  talked: boolean
}

/** The host answers at most this often per bot while its work changes in bursts. */
const GAP_MS = 800

/** Orca's own line for a bot's first moments, always in English. */
const SETTING_UP = /^Getting set up\b/

let lines: ReadonlyMap<string, LumaBotLine> = new Map()
let trees: ReadonlyMap<string, readonly BotChatTreeChat[]> = new Map()
const listeners = new Set<() => void>()
const treeListeners = new Set<() => void>()
const timers = new Map<string, number>()
const reading = new Map<string, { again: boolean }>()

/** The line in a reply that calls for a card it drew. */
const withoutCards = (preview: string): string => preview.replace(/::orca-visual\{[^}]*\}?/g, '')

function lineOf({ chats }: BotChatTreeRead): LumaBotLine {
  const open = chats.filter((chat) => !chat.closed && !chat.person)
  const spoken = open.filter((chat) => chat.origin === 'home' || chat.origin === 'side')
  const talked = chats.some((chat) => Boolean(chat.preview) && !chat.person)
  const latest = spoken.toSorted((a, b) => b.lastActiveAt - a.lastActiveAt)[0]
  return {
    text:
      latest?.preview && !SETTING_UP.test(latest.preview)
        ? listWords(markdownPlainText(readReferMarks(withoutCards(cardsInLine(latest.preview))).text) || '已生成卡片')
        : latest?.onlyTable
          ? '已发送表格'
          : null,
    at: latest?.lastActiveAt ?? 0,
    waiting: open.some(
      (chat) =>
        chat.live === 'needs-you' || chat.running.some((worker) => worker.state === 'needs-you')
    ),
    working: open.some((chat) => chat.live === 'replying' || chat.running.length > 0),
    talked
  }
}

function sameLine(a: LumaBotLine | undefined, b: LumaBotLine): boolean {
  return (
    a?.text === b.text &&
    a.at === b.at &&
    a.waiting === b.waiting &&
    a.working === b.working &&
    a.talked === b.talked
  )
}

async function read(bot: BotRef): Promise<void> {
  const key = botRefKey(bot)
  const running = reading.get(key)
  if (running) {
    running.again = true
    return
  }
  const state = { again: false }
  reading.set(key, state)
  try {
    const readTree = await callBotRpc<BotChatTreeRead>(bot, 'bots.chatTree', { botId: bot.id })
    trees = new Map(trees).set(key, readTree.chats)
    treeListeners.forEach((listener) => listener())
    const line = lineOf(readTree)
    if (!sameLine(lines.get(key), line)) {
      lines = new Map(lines).set(key, line)
      listeners.forEach((listener) => listener())
    }
  } catch (error) {
    // The last good line stays; the next change reads again.
    console.error('Failed to read a bot line:', error)
  } finally {
    reading.delete(key)
    if (state.again) {
      soon(bot)
    }
  }
}

function soon(bot: BotRef): void {
  const key = botRefKey(bot)
  if (!timers.has(key)) {
    timers.set(
      key,
      window.setTimeout(() => {
        timers.delete(key)
        void read(bot)
      }, GAP_MS)
    )
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const current = (): ReadonlyMap<string, LumaBotLine> => lines
const subscribeTrees = (listener: () => void): (() => void) => {
  treeListeners.add(listener)
  return () => treeListeners.delete(listener)
}
const currentTrees = (): ReadonlyMap<string, readonly BotChatTreeChat[]> => trees

/** Latest `bots.chatTree` chats per `botRefKey`, shared with `useLumaBotLines` without extra RPC calls. */
export function useLumaBotTrees(): ReadonlyMap<string, readonly BotChatTreeChat[]> {
  return useSyncExternalStore(subscribeTrees, currentTrees)
}

const INITIAL_READ_CONCURRENCY = 2
const BACKGROUND_BATCH_DELAY_MS = 60

/** Lines by `botRefKey`; a bot not read yet has none. Mount once: it also does the reading. */
export function useLumaBotLines(
  bots: readonly Bot[],
  priorityBotId?: string | null
): ReadonlyMap<string, LumaBotLine> {
  const keys = bots.map(botRefKey).join('\n')
  const refs = useMemo(
    () => bots.map(({ hostId, id }): BotRef => ({ hostId, id })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the bots by identity, not each new record
    [keys]
  )
  useEffect(() => {
    let cancelled = false
    const priority = priorityBotId ? refs.find((ref) => ref.id === priorityBotId) : refs[0]
    const rest = priority ? refs.filter((ref) => ref !== priority) : refs
    if (priority) {
      void read(priority)
    }
    let batchTimer: number | null = null
    if (rest.length > 0) {
      const startRest = (): void => {
        batchTimer = null
        if (cancelled) {
          return
        }
        let cursor = 0
        const worker = async (): Promise<void> => {
          while (!cancelled && cursor < rest.length) {
            const next = rest[cursor++]!
            await read(next)
          }
        }
        const count = Math.min(INITIAL_READ_CONCURRENCY, rest.length)
        for (let i = 0; i < count; i++) {
          void worker()
        }
      }
      if (rest.length > INITIAL_READ_CONCURRENCY) {
        // Yield briefly so the active chat's snapshot and composer mount do not contend with N sidebar RPCs.
        batchTimer = window.setTimeout(startRest, BACKGROUND_BATCH_DELAY_MS)
      } else {
        startRest()
      }
    }
    const stops = refs.map((ref) =>
      onBotsChanged(() => soon(ref), ref.hostId, { botId: ref.id, kinds: BOT_WORK_KINDS })
    )
    return () => {
      cancelled = true
      if (batchTimer !== null) {
        window.clearTimeout(batchTimer)
      }
      stops.forEach((stop) => stop())
    }
  }, [refs, priorityBotId])
  return useSyncExternalStore(subscribe, current)
}
