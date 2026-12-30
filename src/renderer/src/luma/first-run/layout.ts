// 小窗口里每一页的上半截多高、Bot 坐在哪、多大。开场的画面和真窗口都从这里算，两边才对得上。
export type FirstPage = 'hello' | 'name' | 'ai' | 'get' | 'ready' | 'key' | 'done'

/** 字少的页让它占大一点，东西多的页让一让。 */
const SCENE: Record<FirstPage, number> = { hello: 0.5, name: 0.275, ai: 0.295, get: 0.42, ready: 0.42, key: 0.315, done: 0.42 }

/** `height`：窗口里面多高。 */
export const sceneHeight = (page: FirstPage, height: number): number =>
  Math.round(height * (height < 560 && SCENE[page] < 0.4 ? 0.2 : SCENE[page]))
export const botSize = (page: FirstPage, height: number): number =>
  Math.round(Math.min(page === 'hello' ? 300 : 230, (sceneHeight(page, height) - 10) / 0.64))
/** 画布往下探出那条沿多少，肚子底下正好被沿挡住。 */
export const botSink = (size: number): number => size * (1 - 0.793)
