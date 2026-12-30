// 哪些账号能用：把几家各自的登录状态收成一种说法，表单和设置都读这里。
import { useBots } from '@/lib/bot-catalog'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { usePicksNetwork } from '../state/edition'
import { KEYS_CHANGED, lumaKeys, lumaServices } from './luma-calls'
import { useCallback, useEffect, useState } from 'react'
import { useAntigravityChatSignIn } from '@/components/provider-accounts/use-antigravity-chat-sign-in'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { CodexRateLimitAccountsState } from '../../../../shared/agent-accounts/managed-account-types'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { BotAgent } from '../../../../shared/bot-types'

export { lumaAgentName } from './agent-names'

export type LumaAccountState = 'checking' | 'out' | 'in' | 'expired' | 'limited'
export type LumaAccount = {
  state: LumaAccountState
  who: string | null
  /** When a used-up allowance comes back; null when nobody said. */
  resetsAt: number | null
}

const LOCAL = { kind: 'local' } as const

function usedUp(limits: ProviderRateLimits | null): { resetsAt: number | null } | null {
  const full = [limits?.session, limits?.weekly].filter(
    (window) => window && window.usedPercent >= 100 && (window.resetsAt ?? Infinity) > Date.now()
  )
  if (full.length === 0) {
    return null
  }
  const times = full.map((window) => window!.resetsAt)
  return { resetsAt: times.includes(null) ? null : Math.max(...(times as number[])) }
}

function withLimits(account: LumaAccount, limits: ProviderRateLimits | null): LumaAccount {
  const full = account.state === 'in' ? usedUp(limits) : null
  return full ? { ...account, state: 'limited', resetsAt: full.resetsAt } : account
}

function codexAccount(state: CodexRateLimitAccountsState | null): LumaAccount {
  if (!state) {
    return { state: 'checking', who: null, resetsAt: null }
  }
  const active = state.accounts.find((account) => account.id === state.activeAccountId)
  const own = state.systemDefault
  return active
    ? { state: 'in', who: active.email, resetsAt: null }
    : own?.hasAuth && own.authKind !== 'none'
      ? { state: 'in', who: own.email, resetsAt: null }
      : { state: 'out', who: null, resetsAt: null }
}

export type LumaAccounts = {
  codex: LumaAccount
  antigravity: LumaAccount
  publicChoice?: { googlePending: boolean; first: BotAgent | undefined; claudeKeyed?: boolean; claudeAccount?: boolean; keyed: boolean | null }
  /** Every ChatGPT account signed in here, and the one in use. */
  codexState?: CodexRateLimitAccountsState | null
  setCodex: (state: CodexRateLimitAccountsState) => void
  recheck: () => void
}

export function useLumaAccounts(): LumaAccounts {
  const [codex, setCodex] = useState<CodexRateLimitAccountsState | null>(null)
  const personal = usePicksNetwork()
  const first = useBots().filter((bot) => bot.hostId === LOCAL_EXECUTION_HOST_ID)
    .toSorted((a, b) => a.createdAt - b.createdAt)[0]?.agent
  const [claudeAccount, setClaudeAccount] = useState(false)
  const [claudeKeyed, setClaudeKeyed] = useState(false)
  const [keyed, setKeyed] = useState<boolean | null>(null)
  const limits = useAppStoreKey('rateLimits')
  const google = useAntigravityChatSignIn(LOCAL)
  const recheck = useCallback(() => {
    window.api.codexAccounts.list().then(setCodex, () => setCodex({ accounts: [], activeAccountId: null }))
    if (personal) {
      const readServices = lumaServices?.list
        ? lumaServices.list().catch(() => [])
        : Promise.resolve([])
      void Promise.all([lumaKeys.list().catch(() => []), readServices]).then(
        ([keys, services]) => {
          const claude = keys.find(key => key.provider === 'claude')
          setClaudeAccount(claude?.mode === 'account' && !!claude.loggedIn)
          setClaudeKeyed(claude?.mode !== 'account' && !!claude?.saved)
          setKeyed(
            keys.some((key) => key.provider === 'deepseek' && key.saved) ||
              services.some((service) => service.hasKey && service.models.length > 0)
          )
        },
        () => setKeyed(false)
      )
    }
  }, [personal])
  useEffect(() => {
    recheck()
    window.addEventListener(KEYS_CHANGED, recheck)
    return () => window.removeEventListener(KEYS_CHANGED, recheck)
  }, [recheck])
  return {
    ...(personal ? { publicChoice: { first, claudeAccount, claudeKeyed, keyed, googlePending: google.status === 'unknown' } } : {}),
    codex: withLimits(codexAccount(codex), limits.codex),
    antigravity: withLimits(
      {
        state:
          google.auth === 'signedIn' ? 'in' : google.auth === 'signedOut' ? 'out' : 'checking',
        who: null,
        resetsAt: null
      },
      limits.antigravity
    ),
    codexState: codex,
    setCodex,
    recheck
  }
}

export function checkingNewAccount(accounts: LumaAccounts, settled: boolean): boolean {
  return !!accounts.publicChoice &&
    (!settled || accounts.publicChoice.googlePending || accounts.publicChoice.keyed === null || accounts.codex.state === 'checking')
}

export function readyLumaAgent(
  choices: readonly BotAgent[],
  accounts: Pick<LumaAccounts, 'codex' | 'antigravity' | 'publicChoice'>,
  fallback: BotAgent | undefined
): BotAgent | undefined {
  if (accounts.publicChoice) {
    const { first, keyed, claudeKeyed } = accounts.publicChoice
    const ready = (agent: BotAgent | undefined): agent is BotAgent =>
      !!agent && choices.includes(agent) && (agent === 'claude' ? !!(accounts.publicChoice?.claudeAccount || claudeKeyed) : agent === 'dsh' ? !!keyed :
        (agent === 'codex' || agent === 'antigravity') && accounts[agent].state === 'in')
    if (ready(first)) return first
    if (ready(fallback)) return fallback
    return choices.find(ready) ?? 'dsh'
  }
  if (choices.includes('dsh')) {
    return 'dsh'
  }
  const ready = (['antigravity', 'codex'] as const).find(
    (agent) => choices.includes(agent) && accounts[agent].state === 'in'
  )
  return ready ?? fallback ?? choices[0]
}
