import { expect, it } from 'vitest'
import { FACE_COLORS, FACE_WHO } from '../../../../shared/luma/faces'
import { eyesOn, brightness } from './cub-light'
import { EYE_INK, faceColors } from './cub-shapes'

it('gives every body eyes that show, dark ink on the native avatars and light on dark bodies', () => {
  expect(eyesOn('#F5C544')).toBe(EYE_INK)
  expect(eyesOn('#1A1B1D')).toBe('#FFFFFF')
  for (const who of FACE_WHO) {
    for (let color = 0; color < FACE_COLORS; color += 1) {
      const body=faceColors({who,color}).body
      const expected=eyesOn(body)
      expect(expected===EYE_INK || expected==='#FFFFFF').toBe(true)
      if(expected===EYE_INK)expect((brightness(body)+.05)/(brightness(EYE_INK)+.05)).toBeGreaterThanOrEqual(4.5)
    }
  }
})
