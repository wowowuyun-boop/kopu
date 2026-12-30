// 聊天右边的「打开区」。平时不存在；网页、文件、相册、终端都放在同一块里，多个时在顶部切换。
// 以后的看板也走这里：在 LumaOpenItem 里加一种，再到 LumaOpenArea 的 VIEWS 里配上画它的组件。
import { useSyncExternalStore } from 'react'
import type { LumaLetter } from '../chat/LumaLetters'

export type LumaOpenItem =
  /** `tabId`: the page's own record in the browser store, which a bot's browser commands use too. */
  | { kind: 'web'; key: string; tabId: string }
  | { kind: 'board'; key:string;id:string;botId:string;title:string }
  | { kind: 'file'; key: string; path: string }
  | { kind: 'album'; key: string; title: string; paths: readonly string[] }
  | { kind: 'terminal'; key: string; tabId: string }
  /** Words too long for the chat: what two Bots said to each other, or one long answer. */
  | { kind: 'letters'; key: string; title: string; letters: readonly LumaLetter[] }

/** One bot's own set of open things, by its home workspace. */
export type LumaArea = { items: readonly LumaOpenItem[]; active: string }

type State = {
  areas: ReadonlyMap<string, LumaArea>
  /** What the owner dragged it to; null until they do. */
  width: number | null
  wide: boolean
}

const WIDTH_KEY = 'luma.open.width'
export const OPEN_MIN = 360
export const CHAT_MIN = 380
const listeners = new Set<() => void>()
let state: State = {
  areas: new Map(),
  width: Number(localStorage.getItem(WIDTH_KEY)) || null,
  wide: false
}

function set(next: Partial<State>): void {
  state = { ...state, ...next }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const readLumaOpen = (): State => state
export const useLumaOpen = (): State => useSyncExternalStore(subscribe, readLumaOpen)

/** Shows an item, or brings it forward when the same thing is open already. */
export function showInArea(home: string, item: LumaOpenItem): void {
  const items = state.areas.get(home)?.items ?? []
  const known = items.some((entry) => entry.key === item.key)
  set({
    areas: new Map(state.areas).set(home, {
      items: known ? items.map((entry) => (entry.key === item.key ? item : entry)) : [...items, item],
      active: item.key
    })
  })
}

export function activateInArea(home: string, key: string): void {
  const area = state.areas.get(home)
  if (area) {
    set({ areas: new Map(state.areas).set(home, { ...area, active: key }) })
  }
}

/** The last thing taken away takes the whole area with it. */
export function dropFromArea(home: string, key: string): void {
  const area = state.areas.get(home)
  const at = area?.items.findIndex((entry) => entry.key === key) ?? -1
  if (!area || at < 0) {
    return
  }
  const items = area.items.toSpliced(at, 1)
  const areas = new Map(state.areas)
  if (items.length === 0) {
    areas.delete(home)
  } else {
    const next = items[Math.min(at, items.length - 1)]!.key
    areas.set(home, { items, active: area.active === key ? next : area.active })
  }
  set({ areas, ...(items.length === 0 ? { wide: false } : {}) })
}

export function setOpenWidth(width: number): void {
  localStorage.setItem(WIDTH_KEY, String(Math.round(width)))
  set({ width })
}

/** The function bar's and the Bots' widths, as the stylesheet has them. */
const sideWidth = (windowWidth: number, rail: boolean): number => (windowWidth < 560 ? 0 : 64) + (rail ? 68 : 296)

const USUAL = 560

/** How wide the area is beside the chat, half of what there is until the owner drags it; null when both don't fit and it lies over the chat instead. */
export function openWidthIn(windowWidth: number, rail: boolean, wanted: number | null): number | null {
  const room = windowWidth - sideWidth(windowWidth, rail)
  const most = room - CHAT_MIN
  return most < OPEN_MIN ? null : Math.max(OPEN_MIN, Math.min(wanted ?? Math.max(USUAL, Math.round(room / 2)), most))
}

export const setOpenWide = (wide: boolean): void => set({ wide })
