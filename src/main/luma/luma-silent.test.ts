import { expect, it } from 'vitest'
import { askerTold, silentWords } from './luma-silent'

const at = 1_000_000
const words = (status: 'working' | 'attention' | 'idle', waited: number, since?: number, failed = false) =>
  silentWords('小墨', at, { status, since: since === undefined ? undefined : at + since, failed }, at + waited)

it('waits while an answer can still come, then says plainly that none did', () => {
  expect(words('working', 40_000, 2_000)).toBeNull()
  expect(words('idle', 9_000, 6_000)).toBeNull()
  expect(words('idle', 12_000, 6_000)).toBe('小墨未回复，请重试。')
  expect(words('idle', 12_000, 6_000, true)).toBe('小墨处理失败，请重试。')
  // An old turn of its says nothing about this question; it may still be starting.
  expect(words('idle', 30_000, -5_000, true)).toBeNull()
  expect(words('idle', 61_000, -5_000, true)).toBe('小墨未回复，请重试。')
  expect(silentWords('小墨', at, { status: undefined, since: undefined, failed: false }, at + 61_000)).toBe('小墨未回复，请重试。')
})

it('never says that something passed on was written down', () => {
  const told = silentWords('账本', at, { status: 'idle', since: at + 6_000, failed: false }, at + 12_000, true)
  expect(told).toBe('账本未回复，无法确认是否已记录，请查看对应对话。')
})

it('says so when it takes very long or waits for the owner itself', () => {
  expect(words('working', 5 * 60_000 + 1, 2_000)).toContain('未回复')
  expect(words('attention', 61_000, 2_000)).toContain('待确认')
})

it('leaves it to the Bot that asked, and speaks up only when that one stays quiet', () => {
  const told = (status: string, said: boolean, waited: number) => askerTold(at, { status, said }, at + waited)
  expect(told('working', false, 30_000)).toBeNull()
  expect(told('idle', true, 5_000)).toBe(true)
  expect(told('idle', false, 5_000)).toBeNull()
  expect(told('idle', false, 21_000)).toBe(false)
})
