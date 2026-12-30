import { EYE_INK } from './cub-shapes'
// 小角色的明暗：没有圆底，也不描边，圆鼓鼓的感觉全靠同一个颜色背光时该有的样子。
type Hsl = readonly [hue: number, saturation: number, light: number]

const parts = (hex: string): [number, number, number] =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number]

/** How bright the eye finds it, 0 to 1. */
export function brightness(hex: string): number {
  const [red, green, blue] = parts(hex).map((part) =>
    part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  ) as [number, number, number]
  return red * 0.2126 + green * 0.7152 + blue * 0.0722
}

function toHsl(hex: string): Hsl {
  const [red, green, blue] = parts(hex)
  const most = Math.max(red, green, blue)
  const least = Math.min(red, green, blue)
  const light = (most + least) / 2
  const range = most - least
  if (range === 0) {
    return [0, 0, light]
  }
  const turn =
    most === red ? (green - blue) / range + (green < blue ? 6 : 0) : most === green ? (blue - red) / range + 2 : (red - green) / range + 4
  return [turn * 60, light > 0.5 ? range / (2 - most - least) : range / (most + least), light]
}

function toHex([hue, saturation, light]: Hsl): string {
  const part = (from: number): string => {
    const at = (from + hue / 30) % 12
    const value = light - saturation * Math.min(light, 1 - light) * Math.max(-1, Math.min(at - 3, 9 - at, 1))
    return Math.round(255 * value)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${part(0)}${part(8)}${part(4)}`
}

/** Warm colors turn a little to red in the shade and cool ones to blue, so neither goes grey. */
function shadedHue(hue: number): number {
  if (hue > 320) {
    return hue - 6
  }
  if (hue < 75) {
    return Math.max(8, hue - 14)
  }
  return hue < 170 ? hue + 14 : hue < 260 ? hue + 6 : hue - 4
}

/** The same color out of the light. */
export function shadeOf(hex: string, by: number): string {
  const [hue, saturation, light] = toHsl(hex)
  return toHex([shadedHue(hue), Math.min(0.62, saturation * (light > 0.75 ? 0.5 : 0.85)), light * by])
}

/** A pale belly out of the light: warmer and only a little darker; the body's own shade would make it look dirty. */
export function bellyShade(hex: string): string {
  const [hue] = toHsl(hex)
  return toHex([hue > 20 && hue < 60 ? 27 : hue, 0.42, 0.72])
}

/** Contrast for the existing transfer bubble. */
export const eyesOn=(body:string):string=>(brightness(body)+0.05)/(brightness(EYE_INK)+0.05)>=4.5?EYE_INK:'#FFFFFF'
