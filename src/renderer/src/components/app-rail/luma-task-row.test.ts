import { describe, expect, it } from 'vitest'
import { taskResultText, taskTimeMs } from './luma-task-row'

describe('luma task rows', () => {
  it('reads zone-less database times as UTC', () => {
    expect(taskTimeMs('2026-12-23 12:15:02')).toBe(Date.UTC(2026, 11, 23, 12, 15, 2))
    expect(taskTimeMs('2026-12-23T12:16:02.662Z')).toBe(Date.UTC(2026, 11, 23, 12, 16, 2, 662))
    expect(taskTimeMs('2026-12-23T21:16:02+09:00')).toBe(Date.UTC(2026, 11, 23, 12, 16, 2))
  })

  it('shows the worker report, never the stored record, and keeps unreadable text', () => {
    expect(taskResultText('{"subject":"已回报","body":"第一行\\n第二行"}')).toBe('第一行\n第二行')
    expect(taskResultText('{"subject":"已回报","body":""}')).toBe('已回报')
    expect(taskResultText('普通文字')).toBe('普通文字')
    expect(taskResultText('{坏的')).toBe('{坏的')
    expect(taskResultText(null)).toBe('')
  })
})
