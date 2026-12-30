// 选了 ChatGPT 或 Google 以后走到哪了。下载和登录全是「账号」页那一套（pages/Accounts.tsx），这里只把它们的状态收成一页一页。
import { useEffect, useState } from 'react'
import { useLumaAccounts } from '../backend/accounts'
import type { ModelProgram } from '../backend/model-program'
import { googleSignInFailureWords, useCodexSignIn, useGoogleSignIn } from '../pages/Accounts'

export type LoginAi = 'codex' | 'antigravity'
/** `ready`：东西有了，还没去登录。`again`：去登录过，没登上。 */
export type LinkPhase = 'load' | 'broke' | 'ready' | 'login' | 'again'

export type Linking = {
  phase: LinkPhase
  program: ModelProgram
  /** 还在看这台电脑上有什么，先别按。 */
  checking: boolean
  /** 已经登录着，程序也在。 */
  signedIn: boolean
  /** Antigravity 要把网页上看到的一串码贴回来。 */
  code: { url: string; busy: boolean; send: (code: string, refused: (reason: string) => void) => void } | null
  alert?: string | null
  verification?: { kind: 'verify' | 'help'; href: string } | null
  go: () => void
  cancel: () => void
}

/** 从「没动静」到「真的停了」留一口气：下完和开始登录之间有一下是空的。 */
const PAUSE_MS = 1200

function usePhase(asked: boolean, program: ModelProgram, login: boolean): LinkPhase {
  const [seen, setSeen] = useState(false)
  const [idle, setIdle] = useState(false)
  const still = asked && !login && !program.step && !program.wrong
  useEffect(() => {
    if (!asked) {
      setSeen(false)
    } else if (login) {
      setSeen(true)
    }
  }, [asked, login])
  useEffect(() => {
    setIdle(false)
    if (!still) {
      return
    }
    const timer = setTimeout(() => setIdle(true), PAUSE_MS)
    return () => clearTimeout(timer)
  }, [still])
  if (login) {
    return 'login'
  }
  if (program.step) {
    return 'load'
  }
  if (program.wrong) {
    return 'broke'
  }
  if (idle) {
    return seen ? 'again' : 'ready'
  }
  return seen ? 'login' : 'load'
}

/** `asked`：用户按过「下载」或「登录」、还没走开的那一家。`onLinked` 只在真的登上以后叫。 */
export function useLinking(asked: LoginAi | null, onLinked: (ai: LoginAi) => void): Record<LoginAi, Linking> {
  const accounts = useLumaAccounts()
  const codex = useCodexSignIn((next) => {
    accounts.setCodex(next)
    if (next.activeAccountId || next.systemDefault?.hasAuth) {
      onLinked('codex')
    }
  })
  const google = useGoogleSignIn(accounts.antigravity, () => onLinked('antigravity'))
  const { flow } = google
  const codexPhase = usePhase(asked === 'codex', codex.program, codex.busy)
  const googlePhase = usePhase(asked === 'antigravity', google.program, flow.signingIn || flow.pending)
  return {
    codex: {
      phase: codexPhase,
      program: codex.program,
      checking: codex.program.checking,
      signedIn: accounts.codex.state === 'in' && !codex.program.missing,
      code: null,
      go: codex.program.missing ? codex.program.fetch : codex.start,
      cancel: () => {
        codex.program.cancel()
        if (codex.busy) {
          void window.api.codexAccounts.cancelPendingLogin()
        }
      }
    },
    antigravity: {
      phase: googlePhase,
      program: google.program,
      checking: google.program.checking || !flow.known,
      signedIn: accounts.antigravity.state === 'in' && !google.program.missing,
      code: flow.url ? { url: flow.url, busy: flow.pending, send: (code, refused) => flow.send(code, refused) } : null,
      alert: flow.alert && !flow.signingIn ? googleSignInFailureWords(flow.alert) : null,
      verification: !flow.signingIn && flow.verification ? { kind: flow.verification.kind, href: flow.verification.href } : null,
      go: google.program.missing ? google.program.fetch : google.start,
      cancel: () => {
        google.program.cancel()
        if (flow.signingIn) {
          flow.cancel()
        }
      }
    }
  }
}
