import { expect, it } from 'vitest'
import { CUB_ORDER, CUBS } from './cub-shapes'
import { isOldPicture, partsOf } from './old-pictures'

const flat = ([red, green, blue]: readonly [number, number, number]): Uint8ClampedArray =>
  Uint8ClampedArray.from({ length: 64 * 64 * 4 }, (_, index) => [red, green, blue, 255][index % 4]!)

it('takes no plain picture for one Luma came with', () => {
  expect(partsOf(flat([10, 20, 30]), 64).slice(0, 3)).toEqual([10, 20, 30])
  for (const color of [[255, 255, 255], [0, 0, 0], [128, 128, 128], [240, 200, 170]] as const) {
    expect(isOldPicture(partsOf(flat(color), 64))).toBe(false)
  }
})

it('keeps each new native silhouette distinct, including the handoff frog',()=>{
 expect(new Set(CUB_ORDER).size).toBe(14)
 expect(Object.keys(CUBS)).toHaveLength(14)
 expect(CUBS.frog.body).toBe('#5fc21c')
})
