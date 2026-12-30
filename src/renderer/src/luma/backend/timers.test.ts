import { expect, it, vi } from 'vitest'
import { scheduleWords, timeUpdates } from './timers'

vi.mock('./luma-calls', () => ({ LUMA_HOME: {}, readLimitWaits: vi.fn(), readStoppedTimers: vi.fn() }))
vi.mock('../bots/bot-actions', () => ({ lumaError: vi.fn() }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: vi.fn() }))

it('writes a new time so that it reads back as chosen', () => {
  const read = (time: Parameters<typeof timeUpdates>[0]): string => scheduleWords((timeUpdates(time) as { rrule: string }).rrule)
  expect(read({ kind: 'daily', hour: 8, minute: 5 })).toBe('每天 8:05')
  expect(read({ kind: 'weekdays', hour: 18, minute: 0 })).toBe('周一到周五 18:00')
  expect(read({ kind: 'weekly', hour: 15, minute: 0, day: 5 })).toBe('每周五 15:00')
  expect(timeUpdates({ kind: 'once', at: 5 })).toEqual({ once: { by: 5 } })
})
