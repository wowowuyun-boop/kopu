// 一家登录了几个账号：在用哪个、换成哪个、再加、移除。账号本身由 Orca 保管，这里只列出来。
import { useState } from 'react'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import {
  callAntigravityAccounts,
  selectAntigravityAccount
} from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import type { useAgyAccountList } from '@/runtime/provider-accounts/sign-in/agy-account-list-store'
import type { CodexRateLimitAccountsState } from '../../../../shared/agent-accounts/managed-account-types'
import { LUMA_HOME } from '../backend/luma-calls'
import { lumaError } from '../bots/bot-actions'
import { LumaMenuButton } from '../shell/LumaMenu'

export const AGY_HOST = { runtime: 'host' } as const

type SavedAccount = { key: string; name: string; on: boolean; select?: () => Promise<void>; remove?: () => Promise<void> }
export type SavedAccounts = { provider: string; list: SavedAccount[]; add: () => void }

export function codexSaved(
  state: CodexRateLimitAccountsState | null | undefined,
  set: (state: CodexRateLimitAccountsState) => void,
  add: () => void
): SavedAccounts {
  const api = window.api.codexAccounts
  const own = state?.systemDefault
  return {
    provider: 'ChatGPT',
    add,
    list: [
      // A sign-in from before accounts were kept one by one: it can be used, but Orca never deletes it.
      ...(own?.hasAuth && own.authKind !== 'none'
        ? [{ key: 'own', name: own.email ?? 'ChatGPT 账号', on: !state?.activeAccountId, select: async () => set(await api.select({ accountId: null })) }]
        : []),
      ...(state?.accounts ?? []).toSorted((a, b) => a.createdAt - b.createdAt).map(({ id, email }) => ({
        key: id,
        name: email,
        on: id === state?.activeAccountId,
        select: async () => set(await api.select({ accountId: id })),
        remove: async () => set(await api.remove({ accountId: id }))
      }))
    ]
  }
}

export function googleSaved({ state, apply, captureSequence }: ReturnType<typeof useAgyAccountList>, add: () => void): SavedAccounts {
  const current = state?.currentAccount
  return {
    provider: 'Antigravity',
    add,
    list: [
      ...(current && !state?.activeAccountId ? [{ key: 'own', name: current.email ?? 'Google 账号', on: true }] : []),
      ...(state?.accounts ?? []).toSorted((a, b) => a.createdAt - b.createdAt).map(({ id, email }) => ({
        key: id,
        name: email ?? 'Google 账号',
        on: id === state?.activeAccountId,
        select: async () => {
          const from = captureSequence()
          apply(await selectAntigravityAccount(LUMA_HOME, AGY_HOST, id, 'keep'), from)
        },
        // agy's one login cannot be taken away while nothing else stands in for it.
        ...(state!.accounts.length > 1 || id !== state?.activeAccountId
          ? {
              remove: async () => {
                const from = captureSequence()
                apply(await callAntigravityAccounts(LUMA_HOME, AGY_HOST, 'Remove', id), from)
              }
            }
          : {})
      }))
    ]
  }
}

export const hasSeveral = ({ list }: SavedAccounts): boolean => list.length > 1 || list.some(({ on }) => !on)

function AccountMenu({ saved, account, add, disabled }: {
  saved: SavedAccounts
  account?: SavedAccount
  add?: () => void
  disabled?: boolean
}): React.JSX.Element | null {
  const confirm = useConfirmationDialog()
  const remove = async (gone: SavedAccount): Promise<void> => {
    const next = gone.on ? saved.list.find((other) => other !== gone && other.select) : undefined
    const sure = await confirm({
      title: `移除「${gone.name}」？`,
      description: next ? `移除后将使用 ${next.name}。` : '移除后，再次使用此账号需要重新登录。',
      confirmLabel: '移除',
      confirmVariant: 'destructive'
    })
    if (sure) {
      await next?.select?.()
      await gone.remove?.()
    }
  }
  const items = [
    ...(add ? [{ label: '添加账号', icon: 'plus' as const, disabled, onPick: add }] : []),
    ...(account?.remove ? [{ label: '移除', icon: 'bin' as const, danger: true, disabled, onPick: () => void remove(account).catch(lumaError) }] : [])
  ]
  return items.length ? <LumaMenuButton label={`${add ? saved.provider : account?.name}：更多`} items={items} /> : null
}

/** Beside the provider's name: another account, and with only one, removing it. */
export const ProviderAccountMenu = ({ saved }: { saved: SavedAccounts }): React.JSX.Element => (
  <AccountMenu saved={saved} add={saved.add} account={hasSeveral(saved) ? undefined : saved.list[0]} />
)

/** Nothing while there is just the one in use. */
export function SavedAccountRows({ saved, busy }: { saved: SavedAccounts; busy: boolean }): React.ReactNode {
  const [switching, setSwitching] = useState(false)
  return hasSeveral(saved) ? saved.list.map((account) => (
    <div key={account.key} className="lm-set-row" style={{ paddingLeft: 36 }}>
      <span><b>{account.name}</b></span>
      {account.on ? <em>使用中</em> : account.select ? (
        <button
          type="button"
          className="lm-pill"
          disabled={busy || switching}
          aria-label={`切换到 ${account.name}`}
          onClick={() => {
            setSwitching(true)
            void account.select!().catch(lumaError).finally(() => setSwitching(false))
          }}
        >
          切换
        </button>
      ) : null}
      <AccountMenu saved={saved} account={account} disabled={busy || switching} />
    </div>
  )) : null
}

