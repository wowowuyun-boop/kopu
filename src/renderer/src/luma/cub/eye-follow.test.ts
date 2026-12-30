import { expect, it } from 'vitest'
import { glance } from './eye-follow'

it('looks toward a mouse nearby, only a little', () => {
  const right = glance(42, 0, 42)!
  expect(right.x).toBeCloseTo(5)
  expect(right.y).toBe(0)
  expect(glance(0, -30, 42)!.y).toBeCloseTo(-3.6)
})

it('comes back to the middle right under the mouse, and takes no notice from afar', () => {
  expect(glance(0, 0, 42)).toEqual({ x: 0, y: 0 })
  expect(glance(90, 0, 42)).toBeNull()
})
