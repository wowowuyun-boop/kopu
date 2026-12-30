import { COLORS, SHAPES, defineColor, type ColorValue } from '@meowsora/bloub-core'
import { mountAvatar, type AvatarOptions, type MountedAvatar } from '@meowsora/bloub-core/player'
import { CUB_ORDER, CUBS, type CubId } from '../cub/cub-shapes'
import { frogAvatar, frogExpression, frogLaugh } from '../cub/frog-belly.js'
export { frogLaugh }
export type BotFinish = 'plush' | 'flat' | 'sticker' | 'matrix'
export type BotLook = { shape: string; color: string; finish: BotFinish }
export type BotMood = 'idle' | 'listen' | 'think' | 'work' | 'speak' | 'sleep'
export type BotPlay = { state?: BotMood; mood?: 'smile' | 'concern' | ''; dark?: boolean; size?: number; paused?: boolean }
export type BotGesture = 'nod' | 'shake' | 'glance' | 'hop' | 'wink'
export type MountedBot = MountedAvatar
const LEAF = CUBS.frog.body
export const colors = [{ id: 'leaf', light: LEAF, dark: LEAF }, ...COLORS.filter(c => c.id !== 'ink'), ...COLORS.filter(c => c.id === 'ink')]
const outline = (radii: readonly number[]): string => radii.map((r, i) => {
  const a = i / radii.length * Math.PI * 2
  return `${i ? 'L' : 'M'}${(r * Math.cos(a) * 50).toFixed(1)} ${(r * Math.sin(a) * 50).toFixed(1)}`
}).join(' ') + 'Z'
const frog = frogAvatar({ finish: 'flat' }).shape
export const shapes = CUB_ORDER.map(id => {
  const native = SHAPES.find(s => s.id === id)
  return { id, name: CUBS[id].name, color: id === 'frog' ? 'leaf' : native!.color, path: outline(id === 'frog' && typeof frog === 'object' ? frog.radii : native!.radii), faceY: native?.faceY ?? 0 }
})
export const shapeId = (id: string): CubId => CUB_ORDER.includes(id as CubId) ? id as CubId : 'frog'
export const bodyColor = (look: BotLook): string => look.shape === 'frog' && look.color === 'ink' ? '#4a4f57' : colors.find(c => c.id === look.color)?.light ?? LEAF
const made = new Map<string, ReturnType<typeof defineColor>>()
function frogColor(look: BotLook) {
  const body = bodyColor(look)
  if (!made.has(body)) made.set(body, defineColor({ name: 'Lumako frog', body: body as Parameters<typeof defineColor>[0]['body'], eyes: '#15151a' }))
  return made.get(body)!
}
export function options(look: BotLook, { state = 'idle', mood = '', dark = false, size = 200, paused = false }: BotPlay = {}): AvatarOptions {
  const common = { size, paused, follow: true, theme: dark ? 'dark' as const : 'light' as const }
  const id = shapeId(look.shape)
  if (id === 'frog') return { ...common, ...frogAvatar({ finish: look.finish, state }), color: frogColor(look), ...(mood ? { expression: frogExpression(mood) } : {}) }
  return { ...common, shape: id, color: (look.color === 'leaf' ? LEAF : look.color) as ColorValue, material: look.finish, state, ...(mood ? { expression: mood } : {}) }
}
export const mount = (canvas: HTMLCanvasElement, look: BotLook, play?: BotPlay): MountedBot => mountAvatar(canvas, options(look, play))
