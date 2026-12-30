// Luma 的根组件，代替上游的 App：只挂聊天要用的服务，不挂 Orca 的外壳、面板和引导。
import './luma.css'
import './timers.css'
import './words'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { LinkRoutingPreferenceDialogProvider } from '@/components/link-actions/link-routing-preference-dialog'
import { useDocumentAppearance } from '@/app-shell/appearance/use-document-appearance'
import { LazyBackgroundService } from '@/app-shell/LazyBackgroundService'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useAppStartupHydration } from '@/app-shell/startup/use-app-startup-hydration'
import { useAppSessionPersistence } from '@/app-shell/storage/use-app-session-persistence'
import { usePersistedUIWriter } from '@/app-shell/storage/use-persisted-ui-writer'
import { useAppShellServices } from '@/app-shell/use-app-shell-services'
import { startNativeChatDraftLoad } from '@/components/native-chat/drafts/native-chat-draft-startup'
import { useRuntimeGraphSync } from '@/runtime/sync-runtime-graph/use-runtime-graph-sync'
import { useAppStore } from '@/store'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import { DARK_READY } from './state/dark-ready'
import { isLumaDark, subscribeLumaLook } from './state/look'
import { LumaShell } from './shell/LumaShell'
import { useLumaTitleBar } from './shell/use-luma-title-bar'

const StructuredAgentSessionStatusBridge = lazy(() =>
  import('@/components/native-chat/session/status/StructuredAgentSessionStatusBridge').then(
    (module) => ({ default: module.StructuredAgentSessionStatusBridge })
  )
)
const StructuredAgentSessionAttentionBridge = lazy(() =>
  import('@/components/native-chat/session/attention/StructuredAgentSessionAttentionBridge').then(
    (module) => ({ default: module.StructuredAgentSessionAttentionBridge })
  )
)
const DictationController = lazy(() =>
  import('@/components/dictation/DictationController').then((module) => ({
    default: module.DictationController
  }))
)

// Orca's own setting starts at following the computer, so what the owner picked in Luma decides, painted over it.
const paint = (): void => usePluginViewCaptureStore.setState({ dark: DARK_READY && isLumaDark() })
paint()
subscribeLumaLook(paint)

const ignoreOnboarding = (): void => {}

function PersistedUIWriter(): null {
  usePersistedUIWriter()
  return null
}

export default function LumaApp(): React.JSX.Element {
  useAppShellServices()
  useEffect(() => {
    const stop = startNativeChatDraftLoad()
    // Preload the chat pane chunk right after initial commit so it overlaps IPC hydration without delaying first paint.
    void import('./chat/LumaChatPane').catch(() => {})
    return stop
  }, [])
  useAppStartupHydration(ignoreOnboarding)
  useAppSessionPersistence()
  useRuntimeGraphSync()
  useDocumentAppearance()
  useLumaTitleBar()
  const voice = useAppStore(
    (state) => state.settings?.voice?.enabled === true || state.dictationState !== 'idle'
  )
  return (
    <>
      <PersistedUIWriter />
      <TooltipProvider>
        <ConfirmationDialogProvider>
          <LinkRoutingPreferenceDialogProvider>
            <LumaShell />
          </LinkRoutingPreferenceDialogProvider>
        </ConfirmationDialogProvider>
        {createPortal(<Toaster closeButton position="top-center" offset={72} />, document.body)}
      </TooltipProvider>
      <LazyBackgroundService boundaryId="luma.background.session-status">
        <StructuredAgentSessionStatusBridge />
      </LazyBackgroundService>
      <LazyBackgroundService boundaryId="luma.background.session-attention">
        <StructuredAgentSessionAttentionBridge />
      </LazyBackgroundService>
      {voice ? (
        <LazyBackgroundService boundaryId="luma.background.dictation">
          <DictationController />
        </LazyBackgroundService>
      ) : null}
    </>
  )
}
