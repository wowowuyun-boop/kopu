import { Suspense, useCallback, useEffect, useState } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { replacePersistentWebview } from '@/components/browser-pane/host-guest/browser-webview-disposal'
import {
  listBrowserPageViewportIdsInSlot,
  registerBrowserOverlaySlotViewport
} from '@/components/browser-pane/host-guest/viewport/browser-page-viewport'
import { webviewRegistry } from '@/components/browser-pane/host-guest/webview-registry'
import { appStoreActions } from '@/store/actions'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { LumaIcon } from '../icons'

const BrowserPane = lazy(
  () => import('@/components/browser-pane/assemble-chrome/browser-workspace-pane')
)

// Orca offers its drawing tool once, beside a button this pane doesn't show.
localStorage.setItem('orca.browser.markup-draw-hint-seen', 'true')

/** What the owner typed, as an address: a bare name is a site, anything else is a search. */
export function typedAddress(typed: string): string {
  const text = typed.trim()
  if (/^https?:\/\//i.test(text)) {
    return text
  }
  return /^[^\s/]+\.[a-z]{2,}(?:[/:?#]\S*)?$/i.test(text) || /^localhost(?:[:/]|$)/i.test(text)
    ? `${/^localhost/i.test(text) ? 'http' : 'https'}://${text}`
    : `https://www.google.com/search?q=${encodeURIComponent(text)}`
}

/** Orca's browser with a plain bar of Luma's own; the bot's browser commands work on the same page. */
export function WebView({
  home,
  tabId,
  active
}: {
  home: string
  tabId: string
  active: boolean
}): React.JSX.Element | null {
  const tab = useAppStoreEntry('browserTabsByWorktree', home)?.find((entry) => entry.id === tabId)
  const pages = useAppStoreEntry('browserPagesByWorkspace', tabId)
  const page = pages?.find((entry) => entry.id === tab?.activePageId) ?? pages?.[0]
  const address = page?.url ?? tab?.url ?? ''
  // The page itself lives in this element, so it outlasts redraws of the pane around it.
  const slot = useCallback(
    (node: HTMLDivElement | null) => {
      const stranded = node ? [] : listBrowserPageViewportIdsInSlot(tabId)
      registerBrowserOverlaySlotViewport(tabId, node)
      stranded.forEach((id) => void replacePersistentWebview(id))
    },
    [tabId]
  )
  const [typed, setTyped] = useState<string | null>(null)
  useEffect(() => setTyped(null), [address])
  if (!tab) {
    return null
  }
  const view = (): Electron.WebviewTag | undefined => (page ? webviewRegistry.get(page.id) : undefined)
  const go = (what: 'goBack' | 'goForward' | 'reload' | 'stop') => () => {
    try {
      view()?.[what]()
    } catch {
      // The page is not up yet; it will show its own state.
    }
  }
  const isFile = /^file:/i.test(address)
  return (
    <div className="lm-web">
      {isFile ? null : (
        <form
          className="lm-web-bar"
          onSubmit={(event) => {
            event.preventDefault()
            if (typed?.trim() && page) {
              const url = typedAddress(typed)
              appStoreActions.setBrowserPageUrl(page.id, url)
              void view()
                ?.loadURL(url)
                .catch(() => {})
              ;(document.activeElement as HTMLElement | null)?.blur()
            }
          }}
        >
          <button type="button" aria-label="后退" disabled={!page?.canGoBack} onClick={go('goBack')}>
            <LumaIcon name="left" />
          </button>
          <button
            type="button"
            aria-label="前进"
            disabled={!page?.canGoForward}
            onClick={go('goForward')}
          >
            <LumaIcon name="forward" />
          </button>
          <button
            type="button"
            aria-label={page?.loading ? '停止' : '刷新页面'}
            onClick={go(page?.loading ? 'stop' : 'reload')}
          >
            <LumaIcon name={page?.loading ? 'close' : 'again'} />
          </button>
          <input
            value={typed ?? address}
            aria-label="网址"
            spellCheck={false}
            placeholder="输入网址或搜索关键词"
            onFocus={(event) => event.target.select()}
            onChange={(event) => setTyped(event.target.value)}
          />
        </form>
      )}
      <div className="lm-web-page">
        <div ref={slot} className="lm-web-slot" />
        <Suspense fallback={null}>
          <BrowserPane
            browserTab={tab}
            isActive={active}
            isWorktreeActive={active}
            chromeShortcutScope="inactive"
          />
        </Suspense>
      </div>
    </div>
  )
}
