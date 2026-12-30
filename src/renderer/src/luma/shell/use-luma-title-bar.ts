import { useEffect } from 'react'
import { getUIZoomFactor } from '@/app-shell/chrome/ui-zoom'

/** Keeps the system's own window buttons on whatever is behind them. */
export function useLumaTitleBar(): void {
  useEffect(() => {
    if (window.api?.ui?.hasNativeTitleBarOverlay !== true) {
      return
    }
    const sync = (): void => {
      // Clear, so the sheet's corner and the ground beside it show through; the marks take the text's color.
      const ink = getComputedStyle(document.documentElement).getPropertyValue('--lm-text2').trim()
      window.api.ui.syncWindowChrome(getUIZoomFactor(), { color: '#00000000', symbolColor: ink || '#525a63' })
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
    return () => observer.disconnect()
  }, [])
}
