// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Doing } from './LumaDoing'
import { LumaTook } from './LumaSteps'

vi.mock('../cub/CubEyes', () => ({ CubEyes: () => null }))

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const quiet = { pic: {} as never, plan: null, open: false, onToggle: null }
const wait = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))

it('shows the time only past thirty seconds, and reads out no step', () => {
  const since = Date.now()
  const { container, rerender } = render(<Doing {...quiet} words="正在查看网页" since={since} />)
  wait(1_000)
  expect(screen.getByRole('button').textContent).toBe('正在查看网页')
  const told = screen.getByRole('status')
  expect(told.textContent).toBe('正在处理')
  wait(60_000)
  rerender(<Doing {...quiet} words="正在编写内容" since={since} />)
  wait(2_500)
  expect(container.querySelector('b')?.textContent).toBe('正在编写内容')
  expect(container.querySelector('time')?.textContent).toMatch(/^1 分 0\d 秒$/)
  expect(told.textContent).toBe('正在处理')
})

it('unfolds only when there is something to show', () => {
  const onToggle = vi.fn()
  const { rerender } = render(<Doing {...quiet} words="正在思考" since={null} />)
  wait(1_000)
  expect(screen.getByRole<HTMLButtonElement>('button').disabled).toBe(true)
  rerender(<Doing {...quiet} words="正在思考" since={null} plan={{ at: 3, total: 6, title: null }} onToggle={onToggle} />)
  fireEvent.click(screen.getByRole('button'))
  expect(onToggle).toHaveBeenCalledOnce()
  expect(screen.getByText('第 3/6 项')).toBeTruthy()
})

it('leaves one line once done, with the steps behind it', () => {
  const messages = [{ id: 'a', role: 'assistant', blocks: [{ type: 'tool-call', name: 'web_fetch', input: { url: 'https://a.cn' }, state: 'completed' }] }] as never
  render(<LumaTook seconds={580} messages={messages} fresh />)
  const line = screen.getByRole('button')
  expect(line.textContent).toBe('用时 9 分 40 秒')
  expect(screen.queryByRole('list')).toBeNull()
  fireEvent.click(line)
  expect(screen.getByRole('list').textContent).toBe('查看 a.cn')
})
