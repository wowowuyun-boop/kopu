import { useEffect } from 'react'
import { zoomLuma } from '../state/look'
import {
  closeLumaPanel,
  collapseLumaRight,
  isLumaPanelOverlay,
  readLumaPanelState
} from '../state/panel'
import {
  closeNewBotModal,
  isLumaRail,
  readLumaView,
  setLumaFinding,
  setLumaSide,
  showLumaPage,
  toggleLumaFull
} from '../state/view'

/** Luma's own few shortcuts; none of Orca's is wired up in this window. */
export function useLumaKeys(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'F11') {
        event.preventDefault()
        if (!event.repeat) {
          toggleLumaFull()
        }
        return
      }
      if (event.isComposing || event.altKey) {
        return
      }
      const view = readLumaView()
      const { finding, creating, page, sideOpen, windowWidth } = view
      // An open menu or a line being edited takes its own Esc first.
      if (event.key === 'Escape' && !event.defaultPrevented) {
        if (creating) {
          closeNewBotModal()
        } else if (finding) {
          setLumaFinding(false)
        } else if (page.kind === 'chat') {
          const panel = readLumaPanelState()
          const overlay = isLumaPanelOverlay(windowWidth, isLumaRail(view))
          if (panel.mode === 'profile') {
            closeLumaPanel()
          } else if (overlay && panel.manualToday) {
            collapseLumaRight(false)
          }
        } else if (page.kind === 'settings' && page.tab !== 'look') {
          showLumaPage({ kind: 'settings', tab: 'look' })
        } else {
          showLumaPage({ kind: 'chat' })
        }
        return
      }
      if (!(event.ctrlKey || event.metaKey) || (event.shiftKey && event.key !== '+')) {
        return
      }
      const step = { '=': 0.5, '+': 0.5, '-': -0.5, '0': 0 }[event.key]
      if (step !== undefined) {
        event.preventDefault()
        zoomLuma(step === 0 ? 0 : window.api.ui.getZoomLevel() + step)
        return
      }
      const key = event.key.toLowerCase()
      if (key === 'k') {
        event.preventDefault()
        setLumaFinding(!finding)
      } else if (key === 'b') {
        event.preventDefault()
        setLumaSide(!sideOpen)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
