// 「今天」四块（等你决定 / 正在做 / 接下来 / 刚做好）的纯数据整理、日期格式与答复防重守卫。
import { botRefKey } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import type { BotChatTreeChat } from '../../../../shared/bots/bot-chat-tree'
import { goesOnWords } from '../../../../shared/luma/clock-words'
import type { LumaLimitWait, LumaMadeFile } from '../../../../shared/luma/views'
import type { LumaTimer } from '../backend/timers'
import { lumaFileKind, type LumaFileKind } from '../icons'

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

const FILE_KIND_LABEL: Record<LumaFileKind, string> = {
  table: '表格',
  pdf: 'PDF',
  text: '文档',
  image: '图片',
  other: '文件'
}

export const TODAY_TIMER_LIMIT = 5
export const TODAY_FILE_LIMIT = 5

export function formatTodayHeadingDate(now = Date.now()): string {
  const d = new Date(now)
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日，${WEEKDAYS[d.getDay()]}`
}

export function formatClockHM(at: number): string {
  const d = new Date(at)
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function isSameDay(a: number, b: number): boolean {
  const da = new Date(a)
  const db = new Date(b)
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  )
}

/** Label below the left time column in 「接下来」: 今天 / 明天 / 周几 (or M月D日 if over a week away). */
export function upcomingDayLabel(at: number, now = Date.now()): string {
  const startToday = new Date(now)
  startToday.setHours(0, 0, 0, 0)
  const startTarget = new Date(at)
  startTarget.setHours(0, 0, 0, 0)
  const diffDays = Math.round((startTarget.getTime() - startToday.getTime()) / 86_400_000)
  if (diffDays <= 0) {
    return '今天'
  }
  if (diffDays === 1) {
    return '明天'
  }
  if (diffDays < 7) {
    return WEEKDAYS[startTarget.getDay()]!
  }
  return `${startTarget.getMonth() + 1}月${startTarget.getDate()}日`
}

export type TodayWorkingItem = {
  key: string
  bot: Bot
  chatId: string
  isHome: boolean
  title: string
  detail: string
  /** Its own chat is at work, so its row says what it does just now. */
  sessionId?: string
  at: number
  /** Stopped for want of quota, and goes on by itself. */
  wait?: LumaLimitWait
}

export type TodayWaitingTarget = {
  key: string
  bot: Bot
  chatId: string
  sessionId: string
  isHome: boolean
  at: number
  /** True when a sub-worker (not the main chat itself) is waiting. */
  fromWorker: boolean
  workerTitle?: string
}

const DEFAULT_CHAT_TITLES = new Set(['New chat', 'Home', 'Home Chat', '新对话', ''])

/** Collect busy Bots & helpers and waiting chats across every Bot from bots.chatTree snapshots. */
export function selectTodayActivity(
  bots: readonly Bot[],
  trees: ReadonlyMap<string, readonly BotChatTreeChat[]>
): { waiting: TodayWaitingTarget[]; working: TodayWorkingItem[] } {
  const waiting: TodayWaitingTarget[] = []
  const working: TodayWorkingItem[] = []

  for (const bot of bots) {
    const chats = trees.get(botRefKey(bot)) ?? []
    for (const chat of chats) {
      if (chat.closed || chat.person) {
        continue
      }
      const isHome = chat.origin === 'home'
      const sessionId = chat.liveSessionId ?? chat.chatId

      // 1. Waiting on owner (main chat or running helper)
      if (chat.live === 'needs-you') {
        waiting.push({
          key: `${bot.id}:${sessionId}`,
          bot,
          chatId: chat.chatId,
          sessionId,
          isHome,
          at: chat.lastActiveAt,
          fromWorker: false
        })
      }
      for (const worker of chat.running) {
        if (worker.state === 'needs-you') {
          waiting.push({
            key: `${bot.id}:worker:${worker.key}`,
            bot,
            chatId: chat.chatId,
            sessionId,
            isHome,
            at: worker.startedAt,
            fromWorker: true,
            workerTitle: worker.title
          })
        }
      }

      // 2. Working (busy Bot and/or running helpers)
      const busyWorkers = chat.running.filter(
        (worker) => worker.state === 'running' || worker.state === 'asking-bot'
      )
      for (const worker of busyWorkers) {
        working.push({
          key: `${bot.id}:w:${worker.key}`,
          bot,
          chatId: chat.chatId,
          isHome,
          title: worker.title || bot.name,
          detail:
            worker.summary?.trim() ||
            (worker.state === 'asking-bot'
              ? '正在询问其他 Bot'
              : worker.waitsOnBackground
                ? '等待后台任务'
                : `${bot.name}的协作任务正在处理`),
          at: worker.startedAt
        })
      }
      if (chat.live === 'replying' && busyWorkers.length === 0) {
        const title = !DEFAULT_CHAT_TITLES.has(chat.title.trim())
          ? chat.title.trim()
          : chat.originLabel || bot.name
        working.push({
          key: `${bot.id}:c:${chat.chatId}`,
          bot,
          chatId: chat.chatId,
          isHome,
          title,
          detail: '正在回复',
          sessionId,
          at: chat.lastActiveAt
        })
      }
    }
  }

  waiting.sort((a, b) => b.at - a.at)
  working.sort((a, b) => b.at - a.at)
  return { waiting, working }
}

/** Work an account's limit stopped halfway, with when it goes on; it stands under 「正在做」 like the rest. */
export function selectTodayWaits(
  waits: readonly LumaLimitWait[],
  bots: readonly Bot[],
  now = Date.now()
): TodayWorkingItem[] {
  return waits.flatMap((wait) => {
    const bot = bots.find(({ id }) => id === wait.botId)
    return bot
      ? [
          {
            key: `${wait.botId}:limit:${wait.sessionId}`,
            bot,
            chatId: wait.sessionId,
            isHome: wait.isHome,
            title: bot.name,
            detail: `额度已用完，${goesOnWords(wait, now)}`,
            at: wait.at,
            wait
          }
        ]
      : []
  })
}

export type TodayTimerItem = {
  id: string
  name: string
  bot: Bot | undefined
  botId: string | null
  timeText: string
  dayText: string
  nextAt: number
}

type TimerRow = Pick<LumaTimer, 'id' | 'name' | 'botId' | 'nextAt' | 'on'>
/** Nearest 5 enabled upcoming timers across all Bots. */
export function selectTodayTimers(
  timers: readonly TimerRow[] | null,
  bots: readonly Bot[],
  now = Date.now()
): TodayTimerItem[] {
  if (!timers) {
    return []
  }
  const botById = new Map(bots.map((bot) => [bot.id, bot]))
  return timers
    .filter((timer): timer is TimerRow & { nextAt: number } => timer.on && timer.nextAt !== null)
    .toSorted((a, b) => a.nextAt - b.nextAt)
    .slice(0, TODAY_TIMER_LIMIT)
    .map((timer) => ({
      id: timer.id,
      name: timer.name,
      bot: timer.botId ? botById.get(timer.botId) : undefined,
      botId: timer.botId,
      timeText: formatClockHM(timer.nextAt),
      dayText: upcomingDayLabel(timer.nextAt, now),
      nextAt: timer.nextAt
    }))
}

export type TodayFileItem = {
  id: string
  name: string
  path: string
  kindLabel: string
  timeText: string
  at: number
  bot: Bot | undefined
}

/** Up to 5 existing files created today, newest first. */
export function selectTodayFiles(
  files: readonly LumaMadeFile[] | null,
  bots: readonly Bot[],
  now = Date.now()
): TodayFileItem[] {
  if (!files) {
    return []
  }
  const botById = new Map(bots.map((bot) => [bot.id, bot]))
  return files
    .filter((file) => file.exists && isSameDay(file.at, now))
    .toSorted((a, b) => b.at - a.at)
    .slice(0, TODAY_FILE_LIMIT)
    .map((file) => ({
      id: file.id,
      name: file.name,
      path: file.path,
      kindLabel: FILE_KIND_LABEL[lumaFileKind(file.path)],
      timeText: formatClockHM(file.at),
      at: file.at,
      bot: file.botId ? botById.get(file.botId) : undefined
    }))
}

/** Which of the 4 sections have content; empty sections are omitted, and all-empty prevents auto-opening. */
export function todaySectionVisibility(counts: {
  decisions: number
  working: number
  timers: number
  files: number
}): {
  showDecisions: boolean
  showWorking: boolean
  showTimers: boolean
  showFiles: boolean
  isEmpty: boolean
} {
  const showDecisions = counts.decisions > 0
  const showWorking = counts.working > 0
  const showTimers = counts.timers > 0
  const showFiles = counts.files > 0
  return {
    showDecisions,
    showWorking,
    showTimers,
    showFiles,
    isEmpty: !showDecisions && !showWorking && !showTimers && !showFiles
  }
}

/** Ensures the same prompt (sessionId + itemId + revision) can only be answered once, and prunes retired/expired prompts. */
export function createPromptAnswerGuard() {
  const inFlight = new Set<string>()
  const answered = new Set<string>()

  const keyOf = (sessionId: string, itemId: string, revision: number): string =>
    `${sessionId}:${itemId}:${revision}`

  const isLocked = (sessionId: string, itemId: string, revision: number): boolean => {
    const key = keyOf(sessionId, itemId, revision)
    return inFlight.has(key) || answered.has(key)
  }

  /** Runs `send` at most once per prompt key. Returns false if already in flight or answered. */
  const submit = async (
    sessionId: string,
    itemId: string,
    revision: number,
    send: () => Promise<boolean>
  ): Promise<boolean> => {
    const key = keyOf(sessionId, itemId, revision)
    if (inFlight.has(key) || answered.has(key)) {
      return false
    }
    inFlight.add(key)
    try {
      const ok = await send()
      if (ok) {
        answered.add(key)
      }
      return ok
    } finally {
      inFlight.delete(key)
    }
  }

  /** Removes expired / retired prompt keys no longer in the live pending set. */
  const prune = (activeKeys: ReadonlySet<string>): void => {
    for (const key of answered) {
      if (!activeKeys.has(key)) {
        answered.delete(key)
      }
    }
  }

  return { keyOf, isLocked, submit, prune }
}

/** Filter out prompts that have expired (no longer pending) or were already accepted. */
export function filterActiveDecisions<T extends { sessionId: string; itemId: string; revision: number; pending: boolean }>(
  items: readonly T[],
  isAccepted: (sessionId: string, itemId: string, revision: number) => boolean
): T[] {
  return items.filter(
    (item) => item.pending && !isAccepted(item.sessionId, item.itemId, item.revision)
  )
}
