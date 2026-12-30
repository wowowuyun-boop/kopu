// @vitest-environment happy-dom
import { startTransition, Suspense, use, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useSidebarSelectionSlider } from './LumaSidebar'

type LayoutRect = { left: number; top: number; width: number; height: number }

function setOffsets(el: HTMLElement | null, rect: LayoutRect): void {
  if (!el) return
  Object.defineProperty(el, 'offsetLeft', { configurable: true, value: rect.left })
  Object.defineProperty(el, 'offsetTop', { configurable: true, value: rect.top })
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: rect.width })
  Object.defineProperty(el, 'offsetHeight', { configurable: true, value: rect.height })
}

function ListHarness({
  items,
  activeId,
  searching = false
}: {
  items: readonly string[]
  activeId: string | null
  searching?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const visibleActive = activeId && items.includes(activeId) ? activeId : null
  const box = useSidebarSelectionSlider(ref, '.lm-row-box[data-on]', visibleActive)

  return (
    <div ref={ref} data-searching={searching ? '1' : '0'}>
      {box ? (
        <span
          className="lm-bot-sel-bg"
          data-slide={box.slide ? '1' : '0'}
          data-x={String(box.x)}
          data-y={String(box.y)}
          data-w={String(box.w)}
          data-h={String(box.h)}
        />
      ) : null}
      {items.map((id, idx) => (
        <div
          key={id}
          className="lm-row-box"
          data-id={id}
          data-on={id === visibleActive ? '' : undefined}
          ref={(el) => setOffsets(el, { left: 0, top: idx * 60, width: 220, height: 56 })}
        >
          {id}
        </div>
      ))}
    </div>
  )
}

function PinHarness({
  pins,
  activeId
}: {
  pins: readonly string[]
  activeId: string | null
}) {
  const ref = useRef<HTMLDivElement>(null)
  const visibleActive = activeId && pins.includes(activeId) ? activeId : null
  const box = useSidebarSelectionSlider(ref, '.lm-pin[aria-current="true"]', visibleActive)

  return (
    <div ref={ref}>
      {box ? (
        <span
          className="lm-bot-sel-bg"
          data-slide={box.slide ? '1' : '0'}
          data-x={String(box.x)}
          data-y={String(box.y)}
        />
      ) : null}
      {pins.map((id, idx) => (
        <button
          key={id}
          type="button"
          className="lm-pin"
          aria-current={id === visibleActive ? 'true' : undefined}
          ref={(el) => setOffsets(el, { left: (idx % 4) * 62, top: Math.floor(idx / 4) * 80, width: 58, height: 76 })}
        >
          {id}
        </button>
      ))}
    </div>
  )
}

describe('useSidebarSelectionSlider follows reordered rows and pins', () => {
  afterEach(() => {
    cleanup()
  })

  it('follows the active Bot when a new message moves it from row 2 to row 1 without sliding, and slides only when switching Bots', () => {
    const { rerender, container } = render(
      <ListHarness items={['ops', 'king', 'book', 'trans']} activeId="king" />
    )
    const bg = () => container.querySelector('.lm-bot-sel-bg')!
    expect(bg().getAttribute('data-y')).toBe('60')
    expect(bg().getAttribute('data-slide')).toBe('0')

    // Active Bot 'king' receives a new message and jumps to row 1 (index 0); total row count unchanged!
    rerender(<ListHarness items={['king', 'ops', 'book', 'trans']} activeId="king" />)
    expect(bg().getAttribute('data-y')).toBe('0')
    expect(bg().getAttribute('data-slide')).toBe('0')

    // Switching to a different Bot ('book' at index 2) slides smoothly
    rerender(<ListHarness items={['king', 'ops', 'book', 'trans']} activeId="book" />)
    expect(bg().getAttribute('data-y')).toBe('120')
    expect(bg().getAttribute('data-slide')).toBe('1')
  })

  it('follows the active Bot when another Bot inserts above it', () => {
    const { rerender, container } = render(
      <ListHarness items={['king', 'ops', 'book', 'trans']} activeId="king" />
    )
    const bg = () => container.querySelector('.lm-bot-sel-bg')!
    expect(bg().getAttribute('data-y')).toBe('0')

    // 'ops' and 'book' get newer messages and jump above 'king' (now at index 2)
    rerender(<ListHarness items={['ops', 'book', 'king', 'trans']} activeId="king" />)
    expect(bg().getAttribute('data-y')).toBe('120')
    expect(bg().getAttribute('data-slide')).toBe('0')
  })

  it('follows pinned Bot reorder in the pinned grid without sliding', () => {
    const { rerender, container } = render(
      <PinHarness pins={['king', 'book', 'sprout']} activeId="king" />
    )
    const bg = () => container.querySelector('.lm-bot-sel-bg')!
    expect(bg().getAttribute('data-x')).toBe('0')
    expect(bg().getAttribute('data-slide')).toBe('0')

    // Pin order changes: 'king' moves from slot 0 to slot 2
    rerender(<PinHarness pins={['book', 'sprout', 'king']} activeId="king" />)
    expect(bg().getAttribute('data-x')).toBe('124')
    expect(bg().getAttribute('data-slide')).toBe('0')
  })

  it('hides highlight when switching to a group without the active Bot, and restores to the right row on group or search return', () => {
    const { rerender, container } = render(
      <ListHarness items={['ops', 'king', 'book', 'trans']} activeId="king" />
    )
    const bg = () => container.querySelector('.lm-bot-sel-bg')
    expect(bg()?.getAttribute('data-y')).toBe('60')

    // Switch to group containing only ['book', 'trans'] -> highlight hides
    rerender(<ListHarness items={['book', 'trans']} activeId="king" />)
    expect(bg()).toBeNull()

    // Switch back to all where 'king' is now at row 3 (index 2) -> snaps straight onto row 3
    rerender(<ListHarness items={['ops', 'book', 'king', 'trans']} activeId="king" />)
    expect(bg()?.getAttribute('data-y')).toBe('120')
    expect(bg()?.getAttribute('data-slide')).toBe('0')

    // Search open and restore (with another reorder while searching) -> lands on exact row
    rerender(<ListHarness items={['ops', 'book', 'king', 'trans']} activeId="king" searching />)
    rerender(<ListHarness items={['king', 'ops', 'book', 'trans']} activeId="king" searching={false} />)
    expect(bg()?.getAttribute('data-y')).toBe('0')
    expect(bg()?.getAttribute('data-slide')).toBe('0')
  })

  it('does not set itself again and again while a slower update waits', async () => {
    const never = new Promise<string>(() => {})
    let begin = (): void => {}
    let tick = (): void => {}
    let drawn = 0
    function Waits(): React.JSX.Element {
      const ref = useRef<HTMLDivElement>(null)
      const [slow, setSlow] = useState<Promise<string> | null>(null)
      const [count, setCount] = useState(0)
      begin = () => startTransition(() => setSlow(never))
      tick = () => setCount((now) => now + 1)
      const box = useSidebarSelectionSlider(ref, '.lm-row-box[data-on]', 'king')
      drawn++
      return (
        <div ref={ref} data-count={count}>
          {box ? <span className="lm-bot-sel-bg" /> : null}
          <div className="lm-row-box" data-on="" ref={(el) => setOffsets(el, { left: 0, top: 0, width: 220, height: 56 })} />
          {slow ? use(slow) : null}
        </div>
      )
    }
    const { container } = render(<Suspense fallback={null}><Waits /></Suspense>)
    await act(async () => begin())
    await act(async () => tick())
    drawn = 0
    // A plain function, so that only what React does for the tick itself is counted.
    flushSync(tick)
    flushSync(tick)
    const once = drawn
    expect(container.querySelector('[data-count="3"] > .lm-bot-sel-bg')).not.toBeNull()
    expect(once).toBe(2)
  })
})
