// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TODAY_COLLAPSE_MS, useCollapsingList } from './use-collapsing-list'

type Item = { id: string; label: string }

function Harness({ items, enabled }: { items: readonly Item[]; enabled: boolean }) {
  const entries = useCollapsingList(items, (x) => x.id, enabled)
  return (
    <ul>
      {entries.map((e) => (
        <li key={e.key} data-key={e.key} data-exiting={e.exiting ? '1' : '0'}>
          {e.item.label}
        </li>
      ))}
    </ul>
  )
}

describe('useCollapsingList', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('keeps a removed item in exiting state for TODAY_COLLAPSE_MS before removing, and cancels if it returns', () => {
    vi.useFakeTimers()
    const a: Item = { id: 'a', label: '整理周报' }
    const b: Item = { id: 'b', label: '查账单' }

    const { rerender, container } = render(<Harness items={[a, b]} enabled />)
    expect(container.querySelectorAll('li')).toHaveLength(2)

    // Item 'a' completes -> stays in DOM with data-exiting="1"
    rerender(<Harness items={[b]} enabled />)
    const exitingA = container.querySelector('li[data-key="a"]')
    expect(exitingA?.getAttribute('data-exiting')).toBe('1')
    expect(container.querySelectorAll('li')).toHaveLength(2)

    // Mid-collapse, item 'a' returns -> immediately un-exits and stays mounted past timer
    rerender(<Harness items={[a, b]} enabled />)
    expect(container.querySelector('li[data-key="a"]')?.getAttribute('data-exiting')).toBe('0')
    act(() => {
      vi.advanceTimersByTime(TODAY_COLLAPSE_MS + 50)
    })
    expect(container.querySelectorAll('li')).toHaveLength(2)

    // Remove 'a' again and let the collapse finish
    rerender(<Harness items={[b]} enabled />)
    expect(container.querySelector('li[data-key="a"]')?.getAttribute('data-exiting')).toBe('1')
    act(() => {
      vi.advanceTimersByTime(TODAY_COLLAPSE_MS)
    })
    expect(container.querySelector('li[data-key="a"]')).toBeNull()
    expect(container.querySelectorAll('li')).toHaveLength(1)
  })

  it('removes immediately without ghost items when disabled', () => {
    const a: Item = { id: 'a', label: '整理周报' }
    const b: Item = { id: 'b', label: '查账单' }
    const { rerender, container } = render(<Harness items={[a, b]} enabled={false} />)
    rerender(<Harness items={[b]} enabled={false} />)
    expect(container.querySelectorAll('li')).toHaveLength(1)
    expect(container.querySelector('li[data-key="a"]')).toBeNull()
  })
})
