import { describe, expect, it, vi } from 'vitest'
import { botRefKey } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import type { BotChatTreeChat } from '../../../../shared/bots/bot-chat-tree'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { LumaMadeFile } from '../../../../shared/luma/views'
import {
  createPromptAnswerGuard,
  filterActiveDecisions,
  selectTodayActivity,
  selectTodayFiles,
  selectTodayTimers,
  todaySectionVisibility,
  upcomingDayLabel
} from './today-data'

const makeBot = (id: string, name: string): Bot =>
  ({ id, hostId: LOCAL_EXECUTION_HOST_ID, name, createdAt: 100 }) as Bot

describe('today-data: 「点一次只答一次」「过期消失」「空的不显示」「时间与筛选」', () => {
  it('answers the same prompt only once even under rapid double-clicks and releases on failure', async () => {
    const guard = createPromptAnswerGuard()
    let resolveFirst!: (ok: boolean) => void
    const send = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveFirst = resolve
        })
    )

    const p1 = guard.submit('s1', 'item-1', 0, send)
    const p2 = guard.submit('s1', 'item-1', 0, send)
    expect(guard.isLocked('s1', 'item-1', 0)).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
    expect(await p2).toBe(false)

    resolveFirst(true)
    expect(await p1).toBe(true)
    // After acceptance, clicking again is still blocked.
    expect(await guard.submit('s1', 'item-1', 0, send)).toBe(false)
    expect(send).toHaveBeenCalledTimes(1)

    // A failed/refused submission unlocks so the user can retry.
    const failSend = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    expect(await guard.submit('s2', 'item-2', 0, failSend)).toBe(false)
    expect(guard.isLocked('s2', 'item-2', 0)).toBe(false)
    expect(await guard.submit('s2', 'item-2', 0, failSend)).toBe(true)
    expect(guard.isLocked('s2', 'item-2', 0)).toBe(true)
  })

  it('drops expired/resolved prompts automatically and prunes stale keys', () => {
    const guard = createPromptAnswerGuard()
    const items = [
      { sessionId: 's1', itemId: 'p1', revision: 0, pending: true },
      { sessionId: 's1', itemId: 'p2', revision: 0, pending: false }
    ]
    const visible = filterActiveDecisions(items, (s, i, r) => guard.isLocked(s, i, r))
    expect(visible.map((x) => x.itemId)).toEqual(['p1'])

    // Once p1 resolves (pending becomes false), it disappears immediately.
    const afterExpiry = filterActiveDecisions(
      [{ sessionId: 's1', itemId: 'p1', revision: 0, pending: false }],
      (s, i, r) => guard.isLocked(s, i, r)
    )
    expect(afterExpiry).toEqual([])
  })

  it('hides empty sections individually and marks all-empty when all four are empty', () => {
    expect(todaySectionVisibility({ decisions: 0, working: 0, timers: 0, files: 0 })).toEqual({
      showDecisions: false,
      showWorking: false,
      showTimers: false,
      showFiles: false,
      isEmpty: true
    })
    expect(todaySectionVisibility({ decisions: 0, working: 1, timers: 0, files: 2 })).toEqual({
      showDecisions: false,
      showWorking: true,
      showTimers: false,
      showFiles: true,
      isEmpty: false
    })
  })

  it('selects nearest 5 enabled timers with 今天/明天/周几 labels and up to 5 existing files made today', () => {
    const now = new Date(2026, 11, 25, 17, 30, 0).getTime() // 2026-12-25 周五
    const bots = [makeBot('b1', '全能王'), makeBot('b2', '账本')]
    const tToday = new Date(2026, 11, 25, 20, 0, 0).getTime()
    const tTomorrow = new Date(2026, 11, 26, 9, 0, 0).getTime()
    const tMonday = new Date(2026, 11, 28, 9, 0, 0).getTime()

    expect(upcomingDayLabel(tToday, now)).toBe('今天')
    expect(upcomingDayLabel(tTomorrow, now)).toBe('明天')
    expect(upcomingDayLabel(tMonday, now)).toBe('周一')

    const timers = [
      { id: 'off', name: '关闭的', botId: 'b1', when: '', next: null, nextAt: tToday, last: null, on: false, once: false },
      { id: 't3', name: '洗牙', botId: 'b1', when: '', next: '周一 9:00', nextAt: tMonday, last: null, on: true, once: false },
      { id: 't1', name: '对账', botId: 'b2', when: '', next: '20:00', nextAt: tToday, last: null, on: true, once: false },
      { id: 't2', name: '早报', botId: 'b1', when: '', next: '明天 9:00', nextAt: tTomorrow, last: null, on: true, once: false },
      { id: 't4', name: '任务4', botId: 'b1', when: '', next: null, nextAt: tMonday + 3600_000, last: null, on: true, once: false },
      { id: 't5', name: '任务5', botId: 'b1', when: '', next: null, nextAt: tMonday + 7200_000, last: null, on: true, once: false },
      { id: 't6', name: '任务6', botId: 'b1', when: '', next: null, nextAt: tMonday + 10800_000, last: null, on: true, once: false }
    ]
    const pickedTimers = selectTodayTimers(timers, bots, now)
    expect(pickedTimers).toHaveLength(5)
    expect(pickedTimers.slice(0, 3).map((t) => [t.name, t.timeText, t.dayText])).toEqual([
      ['对账', '20:00', '今天'],
      ['早报', '9:00', '明天'],
      ['洗牙', '9:00', '周一']
    ])

    const yesterday = new Date(2026, 11, 24, 15, 0, 0).getTime()
    const files: LumaMadeFile[] = [
      { id: 'old', name: '昨天的.md', kind: 'document', path: '/a/昨天的.md', size: 100, botId: 'b1', at: yesterday, exists: true, sessionId: null },
      { id: 'gone', name: '删掉的.csv', kind: 'sheet', path: '/a/删掉的.csv', size: 100, botId: 'b1', at: now - 1000, exists: false, sessionId: null },
      { id: 'f1', name: '采购.csv', kind: 'sheet', path: '/a/采购.csv', size: 100, botId: 'b1', at: now - 5000, exists: true, sessionId: null },
      { id: 'f2', name: '备忘.md', kind: 'document', path: '/a/备忘.md', size: 100, botId: 'b2', at: now - 1000, exists: true, sessionId: null }
    ]
    const pickedFiles = selectTodayFiles(files, bots, now)
    expect(pickedFiles.map((f) => [f.name, f.kindLabel])).toEqual([
      ['备忘.md', '文档'],
      ['采购.csv', '表格']
    ])
  })

  it('collects busy bots/helpers and waiting sessions from chatTree snapshots', () => {
    const bot = makeBot('b1', '小墨')
    const chat: BotChatTreeChat = {
      chatId: 'c1',
      title: 'Home',
      origin: 'home',
      live: 'needs-you',
      lastActiveAt: 1000,
      unread: false,
      closed: false,
      running: [
        {
          key: 'w1',
          title: '整理茶叶笔记',
          state: 'running',
          startedAt: 900,
          summary: '还差两段'
        }
      ],
      runningTotal: 1,
      finished: [],
      finishedTotal: 0,
      failedTotal: 0
    }
    const trees = new Map([[botRefKey(bot), [chat]]])
    const { waiting, working } = selectTodayActivity([bot], trees)
    expect(waiting).toHaveLength(1)
    expect(waiting[0]?.sessionId).toBe('c1')
    expect(working).toHaveLength(1)
    expect(working[0]?.title).toBe('整理茶叶笔记')
    expect(working[0]?.detail).toBe('还差两段')
  })

  it('names the chat whose own status says what it does', () => {
    const bot = makeBot('b1', '小墨')
    const chat = { chatId: 'c1', liveSessionId: 's2', title: 'Home', origin: 'home', live: 'replying', lastActiveAt: 5, running: [] }
    const { working } = selectTodayActivity([bot], new Map([[botRefKey(bot), [chat]]]) as never)
    expect(working).toMatchObject([{ sessionId: 's2', chatId: 'c1', detail: '正在回复' }])
  })
})
