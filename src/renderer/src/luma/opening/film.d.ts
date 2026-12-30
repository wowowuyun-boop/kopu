// 开场的动作和画面（film.js、frog.js 是没有类型的画图代码，这里写清它们给外面用的几样）。长度单位都是窗口里的 CSS 像素。
export type FilmShell = { x: number; y: number; w: number; h: number; r: number; on: number; light: number; text: number }
export type FilmBot = { x: number; y: number; scale: number; sx: number; sy: number; on: number; clip: boolean }
/** `win`：窗口最后在哪，x、y 是正中间。`seat`：Bot 坐的那一点。`bot`：Bot 画布的边长。 */
export type FilmPlace = { win: { x: number; y: number; w: number; h: number; r: number }; seat: { x: number; y: number }; bot: number }
export type FilmBeat = 'peek' | 'climb' | 'tongue' | 'snap' | 'gulp' | 'glow' | 'burp' | 'window' | 'jump' | 'land' | 'skip'
export type FilmHandle = {
  /** `bar`：底下任务栏占屏高的几分之几，没有就是 0。 */
  setDesktop: (image: ImageData | HTMLCanvasElement, bar: number) => void
  play: () => void
  stop: () => void
  warm: () => number
  stats: () => { t: number; level: number; frame: number }
  lost: () => boolean
}
export const Film: {
  /** 秒。window：光球变窗口；land：落进窗口；end：放完。 */
  T: Readonly<Record<'peek' | 'window' | 'land' | 'end', number>>
  create: (
    back: HTMLCanvasElement,
    front: HTMLCanvasElement,
    options: {
      place: () => FilmPlace
      onFrame: (frame: { shell: FilmShell; bot: FilmBot; front: number }) => void
      onEnd: () => void
      onLevel: (zoom: number) => void
      onBeat?: (beat: FilmBeat) => void
    }
  ) => FilmHandle | null
}
