import { useSyncExternalStore } from 'react'
import { applyUIZoom } from '@/app-shell/chrome/ui-zoom'
import { UI_ZOOM_MAX, UI_ZOOM_MIN } from '../../../../shared/app-lifecycle/windows/ui-zoom-level'

const CARET = 'luma.caret'
const COLORS = 'luma.look'
const SWITCH_FEEL = 'botSwitchFeel'

/** `grey`: the unified light look (reads legacy `grey` and `white` alike). `system`: follows the computer. */
export type LumaColors = 'grey' | 'dark' | 'system'
export const readLumaColors = (value: string | null): LumaColors =>
  value === 'dark' || value === 'system' ? value : 'grey'

/** Only controls how the selected grey highlight slides in the left Bot list (`--bot-switch-time` / `--bot-switch-ease`). */
export type BotSwitchFeel = 'crisp' | 'soft' | 'bouncy'
export const readBotSwitchFeel = (value: string | null): BotSwitchFeel =>
  value === 'crisp' || value === 'bouncy' ? value : 'soft'

export type LumaLook = {
  /** The caret glides to where typing goes on. */
  glide: boolean
  colors: LumaColors
  botSwitchFeel: BotSwitchFeel
}

export function zoomLuma(level: number): void {
  const next = Math.max(UI_ZOOM_MIN, Math.min(UI_ZOOM_MAX, level))
  applyUIZoom(next)
  void window.api.ui.set({ uiZoomLevel: next })
}

const listeners = new Set<() => void>()
let look: LumaLook = {
  glide: localStorage.getItem(CARET) !== 'plain',
  // Nobody gets dark without picking it: Orca's own setting starts at following the computer.
  colors: readLumaColors(localStorage.getItem(COLORS)),
  botSwitchFeel: readBotSwitchFeel(localStorage.getItem(SWITCH_FEEL))
}
const night = matchMedia('(prefers-color-scheme: dark)')

export const isLumaDark = (): boolean => look.colors === 'dark' || (look.colors === 'system' && night.matches)

function applySwitchFeelAttr(feel: BotSwitchFeel): void {
  document.documentElement.setAttribute?.('data-bot-switch-feel', feel)
}

document.documentElement.removeAttribute('data-white')
applySwitchFeelAttr(look.botSwitchFeel)
night.addEventListener('change', () => {
  listeners.forEach((listener) => listener())
})

export function setLumaColors(colors: LumaColors): void {
  localStorage.setItem(COLORS, colors)
  look = { ...look, colors }
  listeners.forEach((listener) => listener())
}

export function setLumaGlide(glide: boolean): void {
  localStorage.setItem(CARET, glide ? 'glide' : 'plain')
  look = { ...look, glide }
  listeners.forEach((listener) => listener())
}

export function setBotSwitchFeel(botSwitchFeel: BotSwitchFeel): void {
  localStorage.setItem(SWITCH_FEEL, botSwitchFeel)
  applySwitchFeelAttr(botSwitchFeel)
  look = { ...look, botSwitchFeel }
  listeners.forEach((listener) => listener())
}

export function subscribeLumaLook(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useLumaLook = (): LumaLook => useSyncExternalStore(subscribeLumaLook, () => look)

export const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches
