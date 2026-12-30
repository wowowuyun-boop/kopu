// 第一次打开时给 Bot 挑的样子：形状、颜色、材质，和选样子那一排用的小图。
// 与正式头像共用同一套形状、颜色和材质。
import { colors, shapes, type BotFinish, type BotLook } from './shared-avatar'

export const FROG: BotLook = { shape: 'frog', color: 'leaf', finish: 'plush' }
export const FINISHES: readonly (readonly [BotFinish, string])[] = [
  ['plush', '毛绒'],
  ['flat', '纯色'],
  ['sticker', '贴纸'],
  ['matrix', '点阵']
]
export const COLOR_NAMES: Readonly<Record<string, string>> = {
  leaf: '草绿', brown: '棕', red: '红', orange: '橙', amber: '黄', green: '薄荷绿', turquoise: '湖绿',
  blue: '蓝', purple: '紫', pink: '粉', gray: '灰', ink: '黑'
}
export const NAMES = ['呱呱', '阿团', '小满', '麻薯', '年糕', '豆豆', '阿泡', '糯米'] as const

const KEPT = 'lumako.first-look'
export const keepLook = (botId: string, look: BotLook): void =>
  localStorage.setItem(KEPT, JSON.stringify({ botId, ...look }))

/** 换了形状，颜色跟着换成那个形状自己的。 */
export const withShape = (look: BotLook, shape: string): BotLook =>
  shape === look.shape ? look : { ...look, shape, color: shapes.find(({ id }) => id === shape)?.color ?? look.color }

/** 一张小图，只有轮廓和脸：挑样子那一排用，显卡画不了的电脑上也用它。里面全是这个文件和 bloub 自己的数。 */
export function faceMarkup({ shape, color }: BotLook, dark: boolean): { box: string; inside: string } {
  const s = shapes.find(({ id }) => id === shape) ?? shapes[0]!
  const c = colors.find(({ id }) => id === color) ?? colors[0]!
  const frog = s.id === 'frog'
  const fill = frog && color === 'ink' ? '#4a4f57' : dark ? c.dark : c.light
  const y = s.faceY * 50 - 16
  const face = frog
    ? '<ellipse cy="27" rx="35" ry="20" fill="#fff6d4"/><g fill="#ff8c99"><ellipse cx="-37" cy="12" rx="7" ry="4.500"/><ellipse cx="37" cy="12" rx="7" ry="4.500"/></g><g fill="#15151a"><ellipse cx="-25" cy="-14" rx="6.700" ry="10.500"/><ellipse cx="25" cy="-14" rx="6.700" ry="10.500"/></g>'
    : `<g fill="${color === 'ink' && dark ? '#000' : '#fff'}"><rect x="-11.500" y="${y}" width="10" height="22" rx="5"/><rect x="13" y="${y}" width="10" height="22" rx="5"/></g>`
  return { box: `-62 ${frog ? -54 : -62} 124 124`, inside: `<path d="${s.path}" fill="${fill}"/>${face}` }
}
