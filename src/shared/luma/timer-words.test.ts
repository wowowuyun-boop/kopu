import { expect, it } from 'vitest'
import { aboutWhat, failedInARow, isReminder, lateNote, timerWhy, wasStopped, WORK_GRACE_MINUTES } from './timer-words'

const run = (status: 'completed' | 'dispatch_failed' | 'skipped_unavailable', createdAt: number, more = {}) => ({ status, createdAt, error: null, ...more })

it('counts only failures of the work itself, in a row and since it was last touched', () => {
  const failed = [run('dispatch_failed', 1), run('dispatch_failed', 2), run('dispatch_failed', 3)]
  expect(failedInARow(failed)).toBe(true)
  expect(failedInARow(failed, 2)).toBe(false)
  expect(failedInARow([...failed.slice(0, 2), run('completed', 3), run('dispatch_failed', 4)])).toBe(false)
  // A time skipped while the last one was still at it says nothing either way.
  expect(failedInARow([...failed.slice(0, 2), run('skipped_unavailable', 3), run('dispatch_failed', 4)])).toBe(true)
  // The owner's own stop, and Lumako closing, are no failure.
  expect(failedInARow([...failed.slice(0, 2), run('dispatch_failed', 3, { errorCode: 'runCancelled' })])).toBe(false)
  expect(wasStopped(run('dispatch_failed', 1, { errorCode: 'agentInterruptedOpenChat' }))).toBe(true)
})

it('says why in plain words, and tells money from quota', () => {
  const why = (error: string): string | null => timerWhy({ status: 'dispatch_failed', error })
  expect(why('DeepSeek ended with an error: 402 Insufficient Balance')).toBe('余额不足')
  expect(why("You've hit your usage limit. Try again at 7:04 PM.")).toBe('额度已用完')
  expect(why('Error: connect ECONNREFUSED 127.0.0.1:10809')).toBe('无法连接网络')
  expect(why('TypeError: x is undefined')).toBe('执行失败')
  expect(timerWhy({ status: 'completed', error: null })).toBeNull()
})

it('tells a reminder from work, and what it is about', () => {
  expect(isReminder({ name: '喝水', prompt: '提醒主人喝水' })).toBe(true)
  expect(isReminder({ name: '周账', prompt: '整理这周的账，记得算上外卖', missedRunGraceMinutes: WORK_GRACE_MINUTES })).toBe(false)
  expect(aboutWhat('提醒我开会')).toBe('开会')
  expect(aboutWhat('喝水提醒')).toBe('喝水')
})

it('tells the Bot of lateness only when it is late', () => {
  const due = new Date(2026, 10, 9, 8, 0).getTime()
  expect(lateNote({ name: '周账', prompt: '整理' }, due, due + 60_000)).toBe('')
  expect(lateNote({ name: '周账', prompt: '整理' }, due, due + 3_600_000)).toContain('本来该 8:00 做，刚补上')
})
