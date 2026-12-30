// Luma 自己的界面状态：现在是哪一页、Bot 栏和功能栏开没开、浮层开没开。
import { useSyncExternalStore } from 'react'

export const LUMA_SETTINGS_TABS = ['look', 'permission', 'about', 'logs'] as const
export type LumaSettingsTab = (typeof LUMA_SETTINGS_TABS)[number]

export type LumaPage =
  | { kind: 'chat' }
  | { kind: 'settings'; tab: LumaSettingsTab }
  /** `bot`: only what that one made, or does on time. */
  | { kind: 'assets' | 'timers'; bot?: string }
  /** `tab`: the model accounts instead of the apps. `app`: one app's own page. */
  | { kind: 'links'; tab?: 'accounts'; app?: string }
  | { kind: 'usage' | 'me' }

export type NewBotRequest = {
  /** What another Bot suggested calling it. */
  name?: string
  /** The group tab it is made from, which it joins. */
  group?: string
  /** Where focus returns if the owner closes the modal without creating. */
  returnFocusTo?: HTMLElement | null
}

export type LumaView = {
  page: LumaPage
  /** The owner's choice; a narrow window shows pictures alone whatever it is. */
  sideOpen: boolean
  finding: boolean
  /** Non-null while the centered New Bot modal is open. */
  creating: NewBotRequest | null
  narrow: boolean
  /** Not even room for the function bar: its pages move into a menu above the pictures. */
  tiny: boolean
  windowWidth: number
  /** Rows of pinned pictures that still leave the list below in sight. */
  pinRows: number
  full: boolean
}

const SIDE_KEY = 'luma.side'
/** The stylesheet's narrow rules use the same widths. */
const NARROW = '(width < 760px)'
const TINY = '(width < 560px)'
const pinRowsFor = (height: number): number => (height < 640 ? 1 : height < 800 ? 2 : 3)

/** Pictures alone: the window is narrow, or the owner folded the list. */
export const isLumaRail = ({ narrow, sideOpen }: Pick<LumaView, 'narrow' | 'sideOpen'>): boolean => narrow || !sideOpen

const listeners = new Set<() => void>()
let view: LumaView = {
  page: { kind: 'chat' },
  sideOpen: localStorage.getItem(SIDE_KEY) !== 'closed',
  finding: false,
  creating: null,
  narrow: matchMedia(NARROW).matches,
  tiny: matchMedia(TINY).matches,
  windowWidth: innerWidth,
  pinRows: pinRowsFor(innerHeight),
  full: document.fullscreenElement !== null
}

function set(next: Partial<LumaView>): void {
  view = { ...view, ...next }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const readLumaView = (): LumaView => view
export const useLumaView = (): LumaView => useSyncExternalStore(subscribe, readLumaView)

export function showLumaPage(page: LumaPage): void {
  set({ page, finding: false })
}

export function setLumaSide(sideOpen: boolean): void {
  if (view.narrow) {
    return
  }
  localStorage.setItem(SIDE_KEY, sideOpen ? 'open' : 'closed')
  set({ sideOpen })
}

export const setLumaFinding = (finding: boolean): void => set({ finding })

export function openNewBotModal(request: NewBotRequest = {}): void {
  const trigger =
    request.returnFocusTo !== undefined
      ? request.returnFocusTo
      : document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
  set({ creating: { ...request, returnFocusTo: trigger }, finding: false })
}

export function closeNewBotModal(): void {
  set({ creating: null })
}

window.addEventListener('resize', () => {
  const pinRows = pinRowsFor(innerHeight)
  if (view.windowWidth !== innerWidth || view.pinRows !== pinRows) {
    set({ windowWidth: innerWidth, pinRows })
  }
})

document.addEventListener('fullscreenchange', () =>
  set({ full: document.fullscreenElement !== null })
)

/** The page itself goes full screen, so Esc leaves it too and a browser version works the same. */
export function toggleLumaFull(): void {
  void (
    document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen()
  ).catch((error: unknown) => console.warn('[luma] full screen did not change', error))
}

matchMedia(NARROW).addEventListener('change', (event) => set({ narrow: event.matches }))
matchMedia(TINY).addEventListener('change', (event) => set({ tiny: event.matches }))
