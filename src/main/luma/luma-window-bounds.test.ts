import { describe, expect, it } from 'vitest'
import { firstRunBounds, keepLumaSize, lumaStartBounds } from './luma-window-bounds'

const area = { x: 0, y: 0, width: 1707, height: 912 }

describe('lumaStartBounds', () => {
  it('fills the screen the first time, over a comfortable size', () => {
    expect(lumaStartBounds(undefined, false, area)).toEqual({
      bounds: { x: 222, y: 64, width: 1263, height: 784 },
      maximized: true
    })
  })

  it('turns a saved size that fills the screen into maximized over a comfortable one', () => {
    const start = lumaStartBounds({ x: 0, y: 0, width: 1707, height: 912 }, false, area)
    expect(start.maximized).toBe(true)
    expect(start.bounds.width).toBe(1263)
  })

  it('keeps a size the owner chose, maximized or not', () => {
    const chosen = { x: 40, y: 30, width: 420, height: 640 }
    expect(lumaStartBounds(chosen, false, area)).toEqual({ bounds: chosen, maximized: false })
    expect(lumaStartBounds(chosen, true, area)).toEqual({ bounds: chosen, maximized: true })
  })

  it('brings a window saved on a bigger or gone screen back into sight', () => {
    const start = lumaStartBounds({ x: 1500, y: -200, width: 2000, height: 700 }, false, area)
    expect(start.bounds).toEqual({ x: 0, y: 0, width: 1707, height: 700 })
  })
})

it('opens at the size it was closed with, though the system rounds up', () => {
  const asked = { x: 40, y: 27, width: 900, height: 667 }
  let now = { ...asked, width: 902, height: 671 }
  const window = {
    getBounds: () => now,
    setBounds: (next: Partial<typeof asked>) => {
      now = { ...now, ...next, height: (next.height ?? now.height) + 1 }
    }
  }
  keepLumaSize(window, asked)
  expect(now).toEqual(asked)
})

it('has the first pages in a small window in the middle, clear of a taskbar on any side', () => {
  expect(firstRunBounds({ x: 0, y: 0, width: 1536, height: 824 })).toEqual({ x: 568, y: 110, width: 400, height: 604 })
  // The taskbar on the left of a second screen; a low screen makes it lower, never taller than what is free.
  expect(firstRunBounds({ x: 1968, y: 0, width: 1232, height: 560 })).toEqual({ x: 2384, y: 12, width: 400, height: 536 })
})
