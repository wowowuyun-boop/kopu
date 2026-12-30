// 聊天右边的独立白卡片槽位：共用一个位置，一次只出现一个（打开的文件 > 资料栏 > 今天）。
// 只要窗口放得下（左栏 + 右栏后聊天区仍 >= 480px），右边平时固定开着并显示「今天」（四块全空也照样留着）。
// 点左上角 Bot 换成资料栏、打开文件换成文件；关掉它们都回到「今天」。点「»」主动收起后才记住，点「今天」再开。
// 窗口太窄放不下时自动让开、拉宽后自动回来，不算主人收起。
import { useSyncExternalStore } from 'react'

export type LumaRightKind = 'files' | 'profile' | 'today' | null
export type LumaTodayAuto = 'on' | 'off'

export const PANEL_WIDTH = 340
export const PANEL_GAP = 8
export const PANEL_CHAT_MIN = 480

/** New versioned key: old `luma.today.auto` collapse flag is invalidated once on upgrade. */
const DOCK_KEY = 'luma.right.dock.v2'
const LEGACY_AUTO_KEY = 'luma.today.auto'

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function getStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

/** Reads persisted dock state, invalidating any pre-dock legacy `luma.today.auto=off` exactly once. */
export function readStoredDock(storage: StorageLike | null = getStorage()): LumaTodayAuto {
  if (!storage) {
    return 'on'
  }
  try {
    const v2 = storage.getItem(DOCK_KEY)
    if (v2 === 'off') {
      return 'off'
    }
    if (v2 === 'on') {
      return 'on'
    }
    // First boot after upgrade: invalidate legacy collapse flag once and start docked open.
    if (storage.getItem(LEGACY_AUTO_KEY) !== null) {
      storage.removeItem(LEGACY_AUTO_KEY)
    }
    storage.setItem(DOCK_KEY, 'on')
    return 'on'
  } catch {
    return 'on'
  }
}

export type PanelState = {
  /** Explicit view chosen inside the right slot (excluding files, which override automatically). */
  mode: 'none' | 'profile' | 'today'
  /** Whether the user manually opened 「今天」 while narrow (overlay mode). */
  manualToday: boolean
  /** Persisted docked preference: 'on' by default, 'off' only when owner collapses via 「»」. */
  todayAuto: LumaTodayAuto
}

let state: PanelState = {
  mode: 'none',
  manualToday: false,
  todayAuto: readStoredDock()
}

const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const readLumaPanelState = (): PanelState => state
export const useLumaPanelState = (): PanelState => useSyncExternalStore(subscribe, readLumaPanelState)

function saveDock(next: LumaTodayAuto, storage: StorageLike | null = getStorage()): void {
  if (!storage) {
    return
  }
  try {
    storage.setItem(DOCK_KEY, next)
  } catch {
    // ignore storage quota errors
  }
}

/** When chat cannot keep 480px beside the 340px card + 8px gap, the right card cannot sit docked beside chat. */
export function isLumaPanelOverlay(windowWidth: number, rail: boolean): boolean {
  const navWidth = windowWidth < 560 ? 0 : 64
  const sideWidth = rail ? 68 : 288
  const chatWidth = windowWidth - navWidth - sideWidth - 8 - PANEL_GAP - PANEL_WIDTH
  return chatWidth < PANEL_CHAT_MIN
}

/** True whenever chat still has >= 480px beside the left sidebar and the 340px right card. */
export function canFitLumaRightPanel(windowWidth: number, rail: boolean): boolean {
  return !isLumaPanelOverlay(windowWidth, rail)
}

/** Whether 「今天」 should currently show (ignoring files/profile overrides). Always stays open even when empty. */
export function isLumaTodayWanted(
  windowWidth: number,
  rail: boolean,
  todayAuto: LumaTodayAuto,
  manualToday: boolean
): boolean {
  if (manualToday) {
    return true
  }
  return canFitLumaRightPanel(windowWidth, rail) && todayAuto === 'on'
}

/** Which content occupies the right white-card slot right now. */
export function activeLumaRightSlot(args: {
  hasOpenArea: boolean
  windowWidth: number
  rail: boolean
  state: Pick<PanelState, 'mode' | 'manualToday' | 'todayAuto'>
}): LumaRightKind {
  if (args.hasOpenArea) {
    return 'files'
  }
  if (args.state.mode === 'profile') {
    return 'profile'
  }
  if (
    args.state.mode === 'today' ||
    isLumaTodayWanted(args.windowWidth, args.rail, args.state.todayAuto, args.state.manualToday)
  ) {
    return 'today'
  }
  return null
}

/** Open 「今天」 explicitly (from chat header 「今天」 pill or back from profile); remembers docked-open preference. */
export function openLumaToday(asOverlay = false): void {
  saveDock('on')
  state = {
    mode: 'none',
    manualToday: asOverlay,
    todayAuto: 'on'
  }
  emit()
}

/** Collapse the right card via 「»」 (rememberCollapse = true) or close a narrow overlay without changing docked preference. */
export function collapseLumaRight(rememberCollapse = true): void {
  const nextAuto: LumaTodayAuto = rememberCollapse ? 'off' : state.todayAuto
  if (rememberCollapse) {
    saveDock('off')
  }
  state = {
    mode: 'none',
    manualToday: false,
    todayAuto: nextAuto
  }
  emit()
}

/** Open Bot profile panel without altering the underlying docked 「今天」 preference. */
export function openLumaPanel(): void {
  state = {
    ...state,
    mode: 'profile'
  }
  emit()
}

/** Close Bot profile panel: when docked 「今天」 is enabled and fits, active slot immediately returns to 「今天」. */
export function closeLumaPanel(): void {
  state = {
    ...state,
    mode: 'none'
  }
  emit()
}

/** Clicking chat top-left Bot header: opens profile, or closes profile back to 「今天」 / collapsed. */
export function toggleLumaPanel(currentlyShowing: LumaRightKind): void {
  if (currentlyShowing === 'profile') {
    closeLumaPanel()
  } else {
    openLumaPanel()
  }
}

export function resetLumaPanelForTest(next: Partial<PanelState> = {}): void {
  state = {
    mode: 'none',
    manualToday: false,
    todayAuto: 'on',
    ...next
  }
  emit()
}

// 介绍（SOUL.md 一句话）改完后马上同步给聊天顶部，不用切走再回来。
const purposeListeners = new Set<(botId: string, purpose: string) => void>()

export function notifyLumaPurpose(botId: string, purpose: string): void {
  purposeListeners.forEach((listener) => listener(botId, purpose))
}

export function onLumaPurpose(listener: (botId: string, purpose: string) => void): () => void {
  purposeListeners.add(listener)
  return () => purposeListeners.delete(listener)
}
