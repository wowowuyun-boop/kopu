import { expect, it, vi } from 'vitest'
import { FACE_COLORS, freeFaces, type LumaFace } from '../../shared/luma/faces'

vi.mock('../orca-profiles/profile-storage-paths', () => ({ getProfileUserDataPath: () => 'unused' }))
const { facesFor } = await import('./luma-faces')

const bot = (id: string, createdAt: number, avatar: string | null = 'mascot:A1') => ({ id, createdAt, avatar }) as never
const name = ({ who, color }: LumaFace): string => `${who}${color}`

it('gives the first two their own, and new ones a character nobody has', () => {
  const bots = [bot('h', 1), bot('m', 2), bot('a', 3), bot('b', 4), bot('c', 5)]
  const faces = facesFor({}, bots, { helper: 'h', maker: 'm' })
  expect(Object.fromEntries(Object.entries(faces).map(([id, face]) => [id, name(face)]))).toEqual({ h: 'shark0', m: 'frog0', a: 'axolotl0', b: 'deer0', c: 'oneeye0' })
})

it('keeps what a Bot has when others come and go, and hands a freed one on', () => {
  const faces = facesFor({ a: { who: 'axolotl', color: 0 }, b: { who: 'deer', color: 0 } }, [bot('b', 2), bot('c', 3), bot('d', 4)], { helper: null, maker: null })
  expect([faces.b, faces.c, faces.d].map((face) => name(face!))).toEqual(['deer0', 'axolotl0', 'oneeye0'])
})

it('changes the color once all three are out, and no color twice before each was used', () => {
  const twelve = freeFaces([{ who: 'shark', color: 0 }, { who: 'frog', color: 0 }], 3 + FACE_COLORS - 1)
  const more = twelve.slice(3)
  expect(more.every(({ color }) => color > 0)).toBe(true)
  expect(new Set(more.map(({ color }) => color)).size).toBe(FACE_COLORS - 1)
  expect(new Set(freeFaces([], 27).map(name)).size).toBe(27)
})

it('leaves a Bot with a picture of its own alone until that picture is known to be Luma’s', () => {
  const bots = [bot('a', 1, 'upload:1234')]
  expect(facesFor({}, bots, { helper: null, maker: null })).toEqual({})
  expect(facesFor({}, bots, { helper: null, maker: null }, ['a'])).toEqual({ a: { who: 'axolotl', color: 0 } })
})
