// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ManagedRuntimeInstallState } from '../../../../shared/agent-launch/installation/managed-runtime-install'

type Agent = 'codex' | 'antigravity' | 'claude'
const mocks = vi.hoisted(() => ({
  claude: vi.fn(async (action:string) => [{provider:'claude', saved:true,mode: action==='key'?'key':'account',loggedIn:action!=='logout'}]),
  states: {} as Record<string, unknown>,
  heard: new Set<() => void>(),
  install: vi.fn(async (_subject: { agent: string }) => {}),
  cancel: vi.fn(async () => {}),
  observe: vi.fn(() => () => {}),
  choices: ['dsh'] as string[],
  accounts: {} as Record<string, unknown>,
  add: vi.fn(async () => ({ accounts: [], activeAccountId: 'a' })),
  googleStart: vi.fn(),
  googleSend: vi.fn(),
  googleFlow: {} as Record<string, unknown>,
  openUrl: vi.fn(async () => {}),
  redetect: vi.fn(async () => []),
  network: 'direct',
  agy: { state: null } as Record<string, unknown>,
  agySelect: vi.fn(async () => ({})),
  confirm: vi.fn(async () => true)
}))
vi.mock('@/runtime/hosts/installation/managed-runtime-install-status', () => ({
  readManagedRuntimeInstall: ({ agent }: { agent: string }) => mocks.states[agent] ?? { kind: 'unknown' },
  subscribeManagedRuntimeInstalls: (listener: () => void) => {
    mocks.heard.add(listener)
    return () => mocks.heard.delete(listener)
  },
  observeManagedRuntimeInstall: mocks.observe,
  installManagedRuntime: mocks.install,
  cancelManagedRuntimeInstall: mocks.cancel
}))
vi.mock('@/store', () => ({
  useAppStore: { getState: () => ({ clearLocalDetectedAgents: () => {}, ensureNativeDetectedAgents: mocks.redetect }) }
}))
vi.mock('@/runtime/provider-accounts/sign-in/agy-account-list-store', () => ({
  useAgyAccountList: () => ({ apply: vi.fn(), refresh: vi.fn(), captureSequence: () => ({}), ...mocks.agy })
}))
vi.mock('@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client', () => ({
  selectAntigravityAccount: mocks.agySelect,
  callAntigravityAccounts: vi.fn()
}))
vi.mock('@/components/dismiss/confirmation/confirmation-dialog-context', () => ({ useConfirmationDialog: () => mocks.confirm }))
vi.mock('@/components/bots/use-bot-agent-choices', () => ({
  useBotAgentMenu: () => ({ model: { state: 'settled' }, choices: mocks.choices, defaultAgent: undefined })
}))
vi.mock('@/components/provider-accounts/use-antigravity-chat-sign-in', () => ({
  useAntigravityChatSignInControls: () => ({
    signingIn: false,
    signInDisabled: false,
    pending: false,
    url: null,
    alert: null,
    verification: null,
    flow: null,
    action: 'signIn',
    start: mocks.googleStart,
    send: mocks.googleSend,
    cancel: vi.fn(),
    ...mocks.googleFlow
  })
}))
vi.mock('../backend/accounts', async () => {
  const { lumaAgentName } = await import('../backend/agent-names')
  return { lumaAgentName, readyLumaAgent: () => undefined, useLumaAccounts: () => ({ ...mocks.accounts, setCodex: () => {} }) }
})
vi.mock('../backend/luma-calls', () => ({
  LUMA_HOME: { kind: 'local' },
  KEYS_CHANGED: 'luma:keys-changed',
  lumaKeys: { claude:mocks.claude, list: async () => [{ saved: false }], set: vi.fn() },
  lumaServices: { list: async () => [] },
  call: async () => ({ available: true, value: mocks.network })
}))
vi.mock('../bots/bot-actions', () => ({ lumaError: vi.fn(), lumaErrorWords: String }))
vi.mock('../bots/LumaBrand', () => ({ LumaBrand: () => null }))
vi.mock('../settings/LumaModelSelect', () => ({ LumaModelSelect: () => null }))
vi.mock('../state/usual-model', () => ({ useUsualModels: () => ({}), setUsualModel: vi.fn() }))

const { Accounts, googleSignInFailureWords } = await import('./Accounts')
const { notePicksNetwork } = await import('../state/edition')

const out = { state: 'out', who: null, resetsAt: null }
const signedIn = { ...out, state: 'in' }
let revision = 0
function program(agent: Agent, state: Partial<ManagedRuntimeInstallState>): void {
  mocks.states[agent] = {
    kind: 'known',
    state: { agent, revision: ++revision, available: true, version: null, installedVersion: null, installedCurrent: false, source: null, operation: null, ...state }
  }
  mocks.heard.forEach((listener) => listener())
}
const step = (id: string, phase: string, more: object = {}): Partial<ManagedRuntimeInstallState> =>
  ({ operation: { id, kind: 'install', phase, downloadedBytes: 0, totalBytes: 336e6, ...more } }) as Partial<ManagedRuntimeInstallState>
const row = (name: string): ReturnType<typeof within> => within(screen.getByText(name).closest<HTMLElement>('.lm-set-row')!)
const open = async (onReady?: (agent: string) => void): Promise<void> => {
  render(<Accounts {...(onReady ? { onReady } : {})} />)
  await act(async () => {})
}

beforeEach(() => {
  vi.stubGlobal('api', {
    codexAccounts: { add: mocks.add, cancelPendingLogin: vi.fn() },
    shell: { openUrl: mocks.openUrl }
  })
  notePicksNetwork(true)
  mocks.states = {}
  mocks.choices = ['dsh']
  mocks.accounts = { codex: out, antigravity: { ...out, state: 'checking' } }
  mocks.network = 'direct'
  mocks.googleFlow = {}
  mocks.agy = { state: null }
  program('codex', {})
  program('antigravity', { downloadBytes: 336e6 })
  vi.clearAllMocks()
})
afterEach(() => {
  cleanup()
  notePicksNetwork(false)
  vi.unstubAllGlobals()
})

describe('several accounts with one provider', () => {
  const two = {
    accounts: [{ id: 'a', email: 'a@x', createdAt: 1 }, { id: 'b', email: 'b@x', createdAt: 2 }],
    activeAccountId: 'b'
  }
  const calls: unknown[] = []
  beforeEach(() => {
    calls.length = 0
    mocks.accounts = { codex: { ...signedIn, who: 'b@x' }, codexState: two, antigravity: signedIn }
    for (const agent of ['codex', 'antigravity'] as const) program(agent, { source: 'managed' })
    Object.assign(window.api.codexAccounts, {
      select: async (given: object) => (calls.push(['select', given]), two),
      remove: async (given: object) => (calls.push(['remove', given]), two)
    })
  })

  it('marks the one in use, switches with one press, and moves off an account before removing it', async () => {
    await open()
    expect(row('b@x').getByText('使用中')).toBeTruthy()
    await act(async () => fireEvent.click(row('a@x').getByText('切换')))
    expect(calls).toEqual([['select', { accountId: 'a' }]])
    const menu = row('b@x').getByLabelText('b@x：更多')
    await act(async () => fireEvent.keyDown(menu, { key: 'Enter' }))
    await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: '移除' })))
    expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ description: '移除后将使用 a@x。' }))
    expect(calls.slice(1)).toEqual([['select', { accountId: 'a' }], ['remove', { accountId: 'b' }]])
  })

  it('stays one line for one account, and only signs in on the card', async () => {
    mocks.agy = { state: { accounts: [], activeAccountId: null, currentAccount: { email: 'g@x' } } }
    await open()
    expect(row('Antigravity').getByText(/g@x/)).toBeTruthy()
    expect(screen.queryByLabelText('切换到 g@x')).toBeNull()
    cleanup()
    await open(vi.fn())
    expect(screen.queryByText('a@x')).toBeNull()
    expect(screen.queryByLabelText('ChatGPT：更多')).toBeNull()
  })
})

describe('for a user who brings their own accounts', () => {
  it('downloads before Claude Code login and switches payment only on explicit choice', async () => {
    const ready = vi.fn()
    program('claude', {})
    await open(ready)
    const press = (name: string) => act(async () => { fireEvent.click(row('Claude Code').getByText(name)) })
    await press('登录')
    expect(mocks.install.mock.calls[0]?.[0].agent).toBe('claude')
    expect(mocks.claude).not.toHaveBeenCalled()
    await act(async () => program('claude', { ...step('claude-1', 'succeeded'), source: 'managed' }))
    expect(ready).toHaveBeenCalledWith('claude')
    await press('使用密钥')
    await press('使用账号')
    await press('退出登录')
    expect(mocks.claude.mock.calls.flat()).toEqual(['login','key','account','logout'])
    expect(mocks.openUrl).not.toHaveBeenCalled()
    expect(row('Claude Code').getByText(/运行官方 Claude Code。未登录/)).toBeTruthy()
  })

  it('shows all three alike, with what the first time costs', async () => {
    await open(vi.fn())
    expect(screen.getAllByText(/^(ChatGPT|Antigravity|DeepSeek)$/).map((name) => name.textContent)).toEqual(['ChatGPT', 'Antigravity', 'DeepSeek'])
    expect(row('ChatGPT').getByText('首次使用需下载，几百 MB')).toBeTruthy()
    expect(row('Antigravity').getByText('首次使用需下载，约 336 MB')).toBeTruthy()
    expect(row('Antigravity').getByRole('button').textContent).toBe('登录')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(document.body.textContent).not.toMatch(/CLI|命令行|ACP|主人|Codex/)
  })

  it('goes from one press through the download to signing in, and puts the Bot on it', async () => {
    const onReady = vi.fn()
    await open(onReady)
    await act(async () => fireEvent.click(row('ChatGPT').getByText('登录')))
    expect(mocks.install).toHaveBeenCalledTimes(1)
    expect(mocks.install.mock.calls[0]![0].agent).toBe('codex')
    act(() => program('codex', step('1', 'downloading', { downloadedBytes: 84e6 })))
    expect(row('ChatGPT').getByText('正在下载，84 / 336 MB')).toBeTruthy()
    expect(row('ChatGPT').getByRole('progressbar').getAttribute('value')).toBe('25')
    // Only one to press meanwhile, and it is not another download.
    expect(row('ChatGPT').getAllByRole('button').map((button) => button.textContent)).toEqual(['取消'])
    expect(mocks.add).not.toHaveBeenCalled()
    await act(async () => program('codex', { ...step('1', 'succeeded'), source: 'managed', installedVersion: '1.0.0' }))
    expect(mocks.add).toHaveBeenCalledTimes(1)
    expect(mocks.redetect).toHaveBeenCalled()
    expect(onReady).toHaveBeenCalledWith('codex')
  })

  it('goes on to Antigravity’s sign-in too, even from a page opened again meanwhile', async () => {
    const onReady = vi.fn()
    await open(onReady)
    await act(async () => fireEvent.click(row('Antigravity').getByText('登录')))
    act(() => program('antigravity', step('g', 'downloading')))
    cleanup()
    await act(async () => program('antigravity', { ...step('g', 'succeeded'), source: 'managed' }))
    expect(mocks.googleStart).not.toHaveBeenCalled()
    await open(onReady)
    expect(mocks.googleStart).toHaveBeenCalledTimes(1)
    mocks.accounts = { ...mocks.accounts, antigravity: signedIn }
    act(() => program('antigravity', { ...step('g', 'succeeded'), source: 'managed' }))
    expect(onReady).toHaveBeenCalledWith('antigravity')
  })

  it('stops on 取消 and signs nobody in', async () => {
    await open()
    await act(async () => fireEvent.click(row('ChatGPT').getByText('登录')))
    act(() => program('codex', step('2', 'downloading')))
    fireEvent.click(row('ChatGPT').getByText('取消'))
    expect(mocks.cancel).toHaveBeenCalledWith(expect.objectContaining({ agent: 'codex' }), '2')
    await act(async () => program('codex', step('2', 'cancelled')))
    expect(row('ChatGPT').getByRole('button').textContent).toBe('登录')
    expect(row('ChatGPT').queryByRole('alert')).toBeNull()
    // It lands some other way later: nothing was asked for any more.
    await act(async () => program('codex', { source: 'external' }))
    expect(mocks.add).not.toHaveBeenCalled()
  })

  it('says what went wrong, and tries again', async () => {
    mocks.network = 'http://127.0.0.1:7890'
    await open()
    await act(async () => fireEvent.click(row('ChatGPT').getByText('登录')))
    await act(async () => program('codex', step('3', 'failed', { error: "Couldn't download Codex. Check your network connection or proxy, then try again." })))
    expect(row('ChatGPT').getByRole('alert').textContent).toContain('检查代理')
    await act(async () => fireEvent.click(row('ChatGPT').getByText('重试')))
    expect(mocks.install).toHaveBeenCalledTimes(2)
    // The last one's failure is not this one's.
    act(() => program('codex', step('4', 'downloading')))
    await act(async () => program('codex', { ...step('4', 'succeeded'), source: 'managed' }))
    expect(mocks.add).toHaveBeenCalledTimes(1)
  })

  it('uses the program someone put there themselves, fetching nothing', async () => {
    program('codex', { source: 'external' })
    await open()
    expect(row('ChatGPT').getByText('未登录')).toBeTruthy()
    await act(async () => fireEvent.click(row('ChatGPT').getByText('登录')))
    expect(mocks.install).not.toHaveBeenCalled()
    expect(mocks.add).toHaveBeenCalledTimes(1)
  })

  it('does not start a Bot on an account whose program is gone', async () => {
    mocks.accounts = { ...mocks.accounts, codex: signedIn }
    await open(vi.fn())
    expect(screen.queryByText('使用ChatGPT开始')).toBeNull()
    expect(row('ChatGPT').getByRole('button').textContent).toBe('下载')
  })

  it('shows the specific Antigravity sign-in failure reason and Google account hint when signed out', async () => {
    program('antigravity', { source: 'external' })
    mocks.accounts = { ...mocks.accounts, antigravity: out }
    mocks.googleFlow = {
      alert: "Google didn't accept that code. Sign in again to get a new one.",
      action: 'retry'
    }
    await open()
    expect(row('Antigravity').getByText('使用 Google 账号登录')).toBeTruthy()
    expect(row('Antigravity').getByRole('alert').textContent).toBe('登录码无效或已过期，请重新点「登录」获取新码。')
  })

  it('shows the Google verification link when Google requires account verification', async () => {
    program('antigravity', { source: 'external' })
    mocks.googleFlow = {
      alert: 'Google requires account verification for this Antigravity plan.',
      verification: {
        kind: 'verify',
        href: 'https://accounts.google.com/signin/continue?sarp=1',
        host: 'accounts.google.com'
      },
      action: 'retry'
    }
    await open()
    const alert = row('Antigravity').getByRole('alert')
    expect(alert.textContent).toContain('Google 需要验证此 Google 账号')
    fireEvent.click(within(alert).getByRole('button', { name: '前往验证' }))
    expect(mocks.openUrl).toHaveBeenCalledWith('https://accounts.google.com/signin/continue?sarp=1')
  })

  it('shows the specific code refusal reason and clears the old code on retry', async () => {
    program('antigravity', { source: 'external' })
    mocks.googleFlow = {
      signingIn: true,
      url: 'https://accounts.google.com/o/oauth2/auth?state=abc'
    }
    mocks.googleSend.mockImplementationOnce((_code: string, refused: (reason: string) => void) => {
      refused('This sign-in is no longer active in this client.')
    })
    await open()
    const input = row('Antigravity').getByLabelText('网页登录码') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'old-code' } })
    fireEvent.submit(input.closest('form')!)
    expect(row('Antigravity').getByRole('alert').textContent).toBe('本次登录已失效或超时，请重新点「登录」。')

    // Re-render in non-signing-in retry state and verify clicking 登录 clears the stale code.
    mocks.googleFlow = { signingIn: false, url: null, alert: null }
    act(() => program('antigravity', { source: 'external' }))
    fireEvent.click(row('Antigravity').getByRole('button', { name: '登录' }))
    expect(mocks.googleStart).toHaveBeenCalledTimes(1)
    mocks.googleFlow = { signingIn: true, url: 'https://accounts.google.com/o/oauth2/auth?state=def' }
    act(() => program('antigravity', { source: 'external' }))
    expect((row('Antigravity').getByLabelText('网页登录码') as HTMLInputElement).value).toBe('')
  })
})

describe('googleSignInFailureWords', () => {
  it('translates known agy login failures without mentioning terminal commands and preserves concrete details', () => {
    expect(googleSignInFailureWords('Google sign-in for Antigravity failed: oauth callback state mismatch. Start sign-in again.')).toBe(
      '登录码与本次登录不匹配，请从最新打开的浏览器页面复制。'
    )
    const planWords = googleSignInFailureWords('Antigravity needs a billing plan chosen for this account. Run `agy login` in a terminal to choose one, then try again.')
    expect(planWords).toContain('选择计费计划')
    expect(planWords).not.toMatch(/终端|agy login/)
    const unifiedWords = googleSignInFailureWords('Antigravity is signed in with a unified Google session. Run `agy login` in a terminal to sign in again.')
    expect(unifiedWords).toContain('Antigravity')
    expect(unifiedWords).toContain('Google 账号')
    expect(unifiedWords).not.toMatch(/终端|agy login/)
    expect(googleSignInFailureWords("This Google account can't use Antigravity. Sign in with a different account.")).toBe(
      '此 Google 账号无法使用 Antigravity，请更换账号。'
    )
    expect(googleSignInFailureWords('agy is not installed on this host. Install it, then sign in again.')).toBe(
      '未找到 Antigravity 程序，请重启 Kopu 后重试。'
    )
    expect(googleSignInFailureWords('Google sign-in for Antigravity failed: token exchange failed: Bad Gateway. Start sign-in again.')).toBe(
      '无法连接 Antigravity 登录服务（token exchange failed: Bad Gateway），请检查网络或代理后重试。'
    )
    expect(googleSignInFailureWords('Sign-in failed. Try again.')).toBe('登录失败，请重试。')
    expect(googleSignInFailureWords('Google sign-in for Antigravity failed: unexpected backend code 509. Start sign-in again.')).toBe(
      'Antigravity 登录失败：unexpected backend code 509'
    )
  })
})

it('the owner’s own copy asks for no download and shows what it always did', async () => {
  notePicksNetwork(false)
  mocks.choices = ['dsh', 'codex']
  await open()
  expect(mocks.observe).not.toHaveBeenCalled()
  expect(document.body.textContent).not.toContain('下载')
  expect(screen.queryByText('Antigravity')).toBeNull()
  await act(async () => fireEvent.click(row('ChatGPT').getByText('登录')))
  expect(mocks.install).not.toHaveBeenCalled()
  expect(mocks.add).toHaveBeenCalledTimes(1)
})
