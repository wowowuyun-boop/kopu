import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createLumaCloser, leftWords, lostLines, stayingNote, unfinishedWords, type Left, type Unfinished } from './luma-quit'

vi.mock('electron', () => ({ app: {}, dialog: {}, BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('../tray/system-tray', () => ({ setTrayWords: vi.fn(), tellFromTray: vi.fn() }))
vi.mock('../bots/bot-chat-tree-host', () => ({ readSharedBotChatTreeParts: vi.fn() }))
vi.mock('../ipc/pty/provider/registry', () => ({ getLocalPtyProvider: vi.fn() }))
vi.mock('./luma-limits', () => ({ limitWaits: () => [] }))
vi.mock('./luma-timers', () => ({ timersAhead: () => [], tellOnce: vi.fn() }))

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const busy: Unfinished[] = [{ who: '翻译', asks: false }]
const left = (work: Unfinished[], more: Partial<Left> = {}): Left => ({ work, limits: [], timers: [], ...more })
function setup(first: Unfinished[], more: Partial<Left> = {}) {
  const state = { list: first, more, broken: false, toldAt: 0 }
  const deps = { hide: vi.fn(), tell: vi.fn(), quit: vi.fn(), asks: vi.fn(), toldAt: () => state.toldAt }
  const closer = createLumaCloser({
    ...deps,
    left: async () => {
      if (state.broken) {
        throw new Error('gone')
      }
      return left(state.list, state.more)
    }
  })
  return { state, closer, ...deps }
}

it('quits at once when nothing is under way', async () => {
  const { closer, hide, quit } = setup([])
  await closer.close()
  expect(quit).toHaveBeenCalledTimes(1)
  expect(hide).not.toHaveBeenCalled()
})

it('stays while a Bot works, says for whom, and quits by itself only after it has been quiet for a while', async () => {
  const { closer, state, hide, quit, tell } = setup(busy)
  await closer.close()
  expect(hide).toHaveBeenCalledWith(left(busy))
  await vi.advanceTimersByTimeAsync(60_000)
  state.list = []
  await vi.advanceTimersByTimeAsync(6_000)
  state.list = [{ who: '小墨', asks: true }]
  await vi.advanceTimersByTimeAsync(20_000)
  expect(tell).toHaveBeenLastCalledWith('小墨待确认')
  state.list = []
  await vi.advanceTimersByTimeAsync(10_000)
  expect(quit).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(quit).toHaveBeenCalledTimes(1)
})

it('stays open once the owner opened it again, and never cuts off what it can’t read', async () => {
  const { closer, state, quit, tell, hide } = setup(busy)
  await closer.close()
  closer.shown()
  state.list = []
  await vi.advanceTimersByTimeAsync(120_000)
  expect(quit).not.toHaveBeenCalled()
  expect(tell).toHaveBeenLastCalledWith(null)
  state.broken = true
  await closer.close()
  expect(quit).not.toHaveBeenCalled()
  expect(hide).toHaveBeenCalledTimes(2)
})

it('names those waiting for the owner first', () => {
  expect(unfinishedWords([...busy, { who: '小墨', asks: true }, ...busy])).toBe('小墨待确认，翻译未完成')
})

it('stays for timed work and for an account to come back, and goes once neither is left', async () => {
  vi.setSystemTime(new Date(2026, 10, 9, 18, 0))
  const at = new Date(2026, 10, 10, 8, 0).getTime()
  const { closer, state, quit, tell } = setup([], { timers: [{ what: '喝水', who: '小墨', at }] })
  await closer.close()
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  expect(quit).not.toHaveBeenCalled()
  expect(tell).toHaveBeenLastCalledWith('下一项：明天 8:00 喝水')
  state.more = { limits: [{ who: '翻译', at: new Date(2026, 10, 9, 19, 4).getTime(), guessed: false }] }
  await vi.advanceTimersByTimeAsync(3_000)
  expect(tell).toHaveBeenLastCalledWith('翻译的额度已用完，19:04 恢复后继续')
  expect(quit).not.toHaveBeenCalled()
  state.more = {}
  await vi.advanceTimersByTimeAsync(20_000)
  expect(quit).toHaveBeenCalledTimes(1)
})

it('stays a while after a note beside the clock, so clicking on it still opens Lumako', async () => {
  const { closer, state, quit } = setup([], { timers: [{ what: '开会', who: '小墨', at: Date.now() }] })
  await closer.close()
  state.toldAt = Date.now()
  state.more = {}
  await vi.advanceTimersByTimeAsync(4 * 60_000)
  expect(quit).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(2 * 60_000)
  expect(quit).toHaveBeenCalledTimes(1)
})

it('tells of a Bot that began to wait for the owner while out of sight, once', async () => {
  const { closer, state, asks } = setup(busy)
  await closer.close()
  state.list = [{ who: '翻译', asks: true }]
  await vi.advanceTimersByTimeAsync(20_000)
  expect(asks.mock.calls).toEqual([['翻译']])
})

it('says before quitting what would not be done, and when', () => {
  const now = new Date(2026, 10, 9, 18, 0).getTime()
  const all = left([], {
    limits: [{ who: '翻译', at: new Date(2026, 10, 9, 19, 4).getTime(), guessed: false }],
    timers: [{ what: '喝水', who: '小墨', at: new Date(2026, 10, 10, 8, 0).getTime() }]
  })
  expect(lostLines(all, now)).toEqual(['翻译：额度今晚 19:04 恢复后继续', '明天 8:00　喝水（小墨）'])
  expect(leftWords(left([]), now)).toBe('')
  expect(stayingNote(left([], { timers: all.timers }), now)).toMatchObject({ kind: 'timers', text: expect.stringContaining('存在定时任务，应用将在系统托盘运行') })
})
