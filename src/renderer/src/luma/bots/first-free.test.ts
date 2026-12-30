// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { LumaFace } from '../../../../shared/luma/faces'
import { CUB_FACES, CUB_ORDER, cubOf, type CubId } from '../cub/cub-shapes'
import { firstFree } from './BotFace'

describe('firstFree default monster selection for new Bots', () => {
  it('picks an unused monster first across all 14 before repeating any', () => {
    const picked: CubId[] = []
    const used: LumaFace[] = []
    for (let i = 0; i < CUB_ORDER.length; i += 1) {
      const next = firstFree(used)
      expect(next.pic?.kind).toBe('face')
      if (next.pic?.kind === 'face') {
        const id = cubOf(next.pic.face)
        expect(picked).not.toContain(id)
        picked.push(id)
        used.push(next.pic.face)
      }
    }
    expect(new Set(picked).size).toBe(14)
  })

  it('picks the least-used monster once all 14 are already taken', () => {
    // All 10 used twice EXCEPT 'cloud' which is used only once
    const used = [
      ...CUB_ORDER.map((id) => CUB_FACES[id]),
      ...CUB_ORDER.filter((id) => id !== 'cloud').map((id) => CUB_FACES[id])
    ]
    const next = firstFree(used)
    expect(next.pic?.kind).toBe('face')
    if (next.pic?.kind === 'face') {
      expect(cubOf(next.pic.face)).toBe('cloud')
    }
  })
})
