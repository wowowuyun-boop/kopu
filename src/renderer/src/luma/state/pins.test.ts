import { describe, expect, it } from 'vitest'
import { lumaPinKey, parseLumaPins, placeLumaPin, type LumaPin } from './pins'

const bot = (id: string): LumaPin => ({ kind: 'bot', hostId: 'local', id })

describe('saved pins', () => {
  it('keeps bots and pages, and drops only the entries it cannot read', () => {
    const raw = JSON.stringify({
      version: 1,
      seeded: true,
      pins: [bot('a'), { kind: 'page', id: 'board' }, { kind: 'bot', id: 'no-host' }, 7, bot('a')]
    })
    expect(parseLumaPins(raw)).toEqual({
      version: 1,
      seeded: true,
      pins: [bot('a'), { kind: 'page', id: 'board' }]
    })
    expect(parseLumaPins('{broken').pins).toEqual([])
  })

  it('moves a pin before another and never repeats it', () => {
    const pins = [bot('a'), bot('b'), bot('c')]
    const ids = (list: readonly LumaPin[]) => list.map((pin) => pin.id).join('')
    expect(ids(placeLumaPin(pins, bot('c'), lumaPinKey(bot('a'))))).toBe('cab')
    expect(ids(placeLumaPin(pins, bot('a'), null))).toBe('bca')
    expect(ids(placeLumaPin(pins, bot('d'), lumaPinKey(bot('b'))))).toBe('adbc')
    expect(ids(placeLumaPin(pins, bot('b'), lumaPinKey(bot('b'))))).toBe('abc')
  })
})
