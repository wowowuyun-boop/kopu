// 点聊天里的「学会了…」，资料栏直接翻到技能那一页，把那一条亮一下。
import { useSyncExternalStore } from 'react'
import { openLumaPanel } from './panel'

export type PanelPage = { botId: string; page: 'skills' | 'rules'; look: string | null; seq: number }
let wanted: PanelPage | null = null
let count = 0
const listeners = new Set<() => void>()
const tell = (): void => listeners.forEach((listener) => listener())

export function openPanelPage(botId: string, page: PanelPage['page'], look: string | null = null): void {
  wanted = { botId, page, look, seq: ++count }
  openLumaPanel()
  tell()
}

/** Turned to: the next time the panel opens it starts on its first page again. */
export function pageTurned(seq: number): void {
  if (wanted?.seq === seq) {
    wanted = null
    tell()
  }
}

export const usePanelPage = (botId: string): PanelPage | null =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => (wanted?.botId === botId ? wanted : null)
  )
