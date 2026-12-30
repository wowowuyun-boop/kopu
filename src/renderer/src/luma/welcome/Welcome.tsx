// The first start of a new install: the opening, then a few short pages in a small window (first-run/FirstRun.tsx), then the
// first Bot's chat, which says its line (chat/LumaBlank.tsx). Whoever put the model off finds a card for it above the box
// (ModelCard.tsx). An older install, and the owner's own copy, see none of it.
import { Component, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import type { Bot } from '../../../../shared/bot-types'
import type { NetworkView } from '../../../../shared/luma/diagnostics'
import type { FirstRun as FirstRunKind } from '../../../../shared/luma/opening'
import { call } from '../backend/luma-calls'
import { notePicksNetwork } from '../state/edition'
import { greetFrom, WELCOME } from './greeting'

// With its Bot that moves it is large, and everyone but a new user would load it for nothing.
const FirstRun = lazy(() => import('../first-run/FirstRun').then((module) => ({ default: module.FirstRun })))

/** Pages that break count as pages that are done: the program itself is right behind them. */
class FirstRunGuard extends Component<{ children: ReactNode; done: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }
  componentDidCatch(): void {
    this.props.done()
  }
  render(): ReactNode {
    return this.state.failed ? null : this.props.children
  }
}

function reportFault(error: unknown): void {
  const { name, stack } = error instanceof Error ? error : { name: undefined, stack: undefined }
  void call('luma.fault', { ...(name ? { name: name.slice(0, 80) } : {}), ...(stack ? { stack: stack.slice(0, 20_000) } : {}) }).catch(() => {})
}

/** For the log: which page is used how often, and that something broke. */
function useUseLog(page: string): void {
  useEffect(() => {
    void call('luma.feature', { step: page }).catch(() => {})
  }, [page])
  useEffect(() => {
    const broke = (event: ErrorEvent): void => reportFault(event.error)
    const refused = (event: PromiseRejectionEvent): void => reportFault(event.reason)
    window.addEventListener('error', broke)
    window.addEventListener('unhandledrejection', refused)
    return () => {
      window.removeEventListener('error', broke)
      window.removeEventListener('unhandledrejection', refused)
    }
  }, [])
}

export function Welcome({ bot, page }: { bot: Bot | null; page: string }): React.JSX.Element | null {
  const [fresh, setFresh] = useState(false)
  const [first, setFirst] = useState<FirstRunKind>('no')
  const firstDone = useCallback(() => setFirst('no'), [])
  const firstBroke = useCallback(() => {
    // Whatever broke, the window has to come up and be a whole one.
    void window.api.lumaOpening?.stop().catch(() => {})
    void window.api.lumaOpening?.grow().catch(() => {})
    setFirst('no')
  }, [])
  useEffect(() => {
    void window.api?.lumaOpening?.first().then(setFirst, () => {})
  }, [])
  useUseLog(page)
  useEffect(() => {
    call<NetworkView>('luma.network', {}).then(
      ({ available }) => {
        notePicksNetwork(available)
        setFresh(available && localStorage.getItem(WELCOME) === null)
      },
      () => {}
    )
  }, [])
  const id = bot?.id
  useEffect(() => {
    if (fresh && id) {
      greetFrom(id)
      localStorage.setItem(WELCOME, 'done')
    }
  }, [fresh, id])
  return first === 'no' ? null : (
    <FirstRunGuard done={firstBroke}>
      <Suspense fallback={null}>
        <FirstRun bot={bot} rehearsal={first === 'rehearsal'} onDone={firstDone} />
      </Suspense>
    </FirstRunGuard>
  )
}
