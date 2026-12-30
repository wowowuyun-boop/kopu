import { useEffect, useRef, useState } from 'react'
import type { ClaudeAction, LumaKey } from '../../../../shared/luma/luma-contract'
import { toast } from 'sonner'
import { useLumaAgentMenu } from '../backend/agent-menu'
import { useAntigravityChatSignInControls } from '@/components/provider-accounts/use-antigravity-chat-sign-in'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import {
  lumaAgentName,
  readyLumaAgent,
  useLumaAccounts,
  type LumaAccount
} from '../backend/accounts'
import { LUMA_HOME, lumaKeys } from '../backend/luma-calls'
import { useModelProgram, type ModelProgram, type ProgramAgent } from '../backend/model-program'
import { lumaError, lumaErrorWords } from '../bots/bot-actions'
import { LumaBrand } from '../bots/LumaBrand'
import { clock } from '../chat/failure-words'
import { usePicksNetwork } from '../state/edition'
import { setUsualModel, useUsualModels } from '../state/usual-model'
import { LumaModelSelect } from '../settings/LumaModelSelect'
import { ModelServiceRows } from './ModelServiceRows'
import { useAgyAccountList } from '@/runtime/provider-accounts/sign-in/agy-account-list-store'
import { useOnLaterChange } from '@/components/settings/accounts/providers/use-on-later-change'
import { AGY_HOST, codexSaved, googleSaved, hasSeveral, ProviderAccountMenu, SavedAccountRows, type SavedAccounts } from './SavedAccounts'

function accountWords(account: LumaAccount, using: boolean, instead: string | null): string {
  switch (account.state) {
    case 'checking':
      return '正在检查登录…'
    case 'out':
      return '未登录'
    case 'expired':
      return '登录已过期'
    case 'limited': {
      const back = account.resetsAt
        ? `额度已用完，${clock(account.resetsAt)}恢复。`
        : '额度已用完，请稍后重试。'
      return instead ? `${back}新建的 Bot 默认使用 ${instead}。` : back
    }
    case 'in':
      return [using ? '使用中' : null, account.who].filter(Boolean).join('，') || '可用'
  }
}

/** With several accounts the rows below name them, so the provider's own line does not. */
const named = (account: LumaAccount, saved?: SavedAccounts): LumaAccount =>
  saved ? { ...account, who: hasSeveral(saved) ? null : (saved.list[0]?.name ?? account.who) } : account

/** `onReady`: on the card above the box, where signing in puts this Bot on the account. */
export function Accounts({ onReady }: { onReady?: (agent: 'codex' | 'dsh' | 'antigravity' | 'claude') => void } = {}): React.JSX.Element {
  const accounts = useLumaAccounts()
  const menu = useLumaAgentMenu(LOCAL_EXECUTION_HOST_ID, true, undefined, true)
  const using = readyLumaAgent(menu.choices, accounts, menu.defaultAgent)
  const models = useUsualModels()
  const usingName = using ? lumaAgentName(using) : null
  // Public builds can fetch missing programs when connecting an account.
  const all = usePicksNetwork()
  const has = (agent: 'codex' | 'antigravity' | 'dsh'): boolean => all || menu.choices.includes(agent)
  const codex = useCodexSignIn((next) => {
    accounts.setCodex(next)
    if (next.activeAccountId || next.systemDefault?.hasAuth) onReady?.('codex')
  })
  const google = useGoogleSignIn(accounts.antigravity, () => onReady?.('antigravity'))
  // The sign-in card only signs in; choosing among accounts lives on this page.
  const agy = useAgyAccountList(LUMA_HOME, AGY_HOST, { follow: !onReady })
  const { known, signingIn, flow } = google.flow
  // Each sign-in that ends has saved an account, or put back the one before it.
  useOnLaterChange(onReady || !known || signingIn ? null : `${flow?.flowId}:${flow?.phase}`, () => void agy.refresh({ fresh: true, quiet: true }))
  const saved = onReady ? null : { codex: codexSaved(accounts.codexState, accounts.setCodex, codex.start), antigravity: googleSaved(agy, google.flow.addAccount) }
  const afterDownload = useRef<(() => void) | null>(null)
  const claude = useModelProgram('claude', () => {
    const next = afterDownload.current
    afterDownload.current = null
    next?.()
  })
  const programs: Record<ProgramAgent, ModelProgram> = { claude, codex: codex.program, antigravity: google.program }
  const others = usingName && using !== 'antigravity' && using !== 'codex' ? usingName : null

  return (
    <>
      {onReady ? null : (
        <>
          <h3>账号</h3>
          <p>Bot 通过已登录的账号执行任务。</p>
        </>
      )}
      <div className="lm-set-rows">
        {has('codex') ? (
          <CodexRow
            account={accounts.codex}
            words={accountWords(named(accounts.codex, saved?.codex), using === 'codex', others)}
            signIn={codex}
            saved={saved?.codex}
          />
        ) : null}
        {has('antigravity') ? (
          <GoogleRow
            account={accounts.antigravity}
            words={accountWords(named(accounts.antigravity, saved?.antigravity), using === 'antigravity', others)}
            signIn={google}
            saved={saved?.antigravity}
          />
        ) : null}
        {has('dsh') || onReady ? (
          <>
            <KeyRow provider="deepseek" using={using === 'dsh'} first={onReady !== undefined} onSaved={() => onReady?.('dsh')} />
            <ModelServiceRows onSaved={() => onReady?.('dsh')} />
          </>
        ) : null}
        {all ? (
          <KeyRow provider="claude" using={using === 'claude'} first={onReady !== undefined}
            program={claude} afterDownload={afterDownload} onSaved={() => onReady?.('claude')} />
        ) : null}
        {!all && menu.model.state === 'loading' && menu.choices.length === 0 ? <p role="status">正在检查账号…</p> : null}
        {!all && menu.model.state !== 'loading' && menu.choices.length === 0 ? (
          <div className="lm-set-row">
            <span>
              <b>无可用账号</b>
              <small>请重启 Kopu 后重试</small>
            </span>
          </div>
        ) : null}
      </div>
      {onReady ? (['codex', 'antigravity'] as const).map((agent) => accounts[agent].state === 'in' && !programs[agent].missing ? (
        <button key={agent} type="button" className="lm-big" onClick={() => onReady(agent)}>使用{lumaAgentName(agent)}开始</button>
      ) : null) : null}
      {using && !onReady ? (
        <>
          <h3>默认模型</h3>
          <div className="lm-set-rows">
            <div className="lm-set-row">
              <span>
                <b>模型</b>
                <small>建议使用自动选择。新建的 Bot 将使用此设置</small>
              </span>
              <LumaModelSelect
                key={using}
                agent={using}
                label={`${lumaAgentName(using)}的默认模型`}
                value={models[using]}
                onChange={(model) => setUsualModel(using, model)}
              />
            </div>
          </div>
        </>
      ) : null}
    </>
  )
}

type SetCodex = ReturnType<typeof useLumaAccounts>['setCodex']

export function useCodexSignIn(onSignedIn: SetCodex): { program: ModelProgram; busy: boolean; start: () => void } {
  const [busy, setBusy] = useState(false)
  const start = async (): Promise<void> => {
    setBusy(true)
    try {
      onSignedIn(await window.api.codexAccounts.add())
    } catch (error) {
      // Cancelling ends the same call; only a real failure has something to say.
      if (!/cancel/i.test(error instanceof Error ? error.message : '')) {
        lumaError(error)
      }
    } finally {
      setBusy(false)
    }
  }
  return { program: useModelProgram('codex', () => void start()), busy, start: () => void start() }
}

/** What a row says and offers while its program is not here yet, in place of the account's own state. */
function ProgramGet({ program, signedIn }: { program: ModelProgram; signedIn: boolean }): React.JSX.Element {
  return program.step ? (
    <button type="button" className="lm-pill" onClick={program.cancel}>
      取消
    </button>
  ) : (
    <button type="button" className="lm-pill" onClick={program.fetch}>
      {program.wrong ? '重试' : signedIn ? '下载' : '登录'}
    </button>
  )
}

function ProgramNote({ program }: { program: ModelProgram }): React.JSX.Element | null {
  return program.step ? (
    <progress
      className="lm-get"
      aria-label="下载进度"
      {...(program.step.percent === null ? {} : { value: program.step.percent, max: 100 })}
    />
  ) : program.wrong ? (
    <p className="lm-wrong" role="alert" style={{ width: '100%', marginTop: 0 }}>
      {program.wrong}
    </p>
  ) : null
}

function CodexRow({
  account,
  words,
  signIn: { program, busy, start },
  saved
}: {
  account: LumaAccount
  words: string
  saved?: SavedAccounts
  signIn: ReturnType<typeof useCodexSignIn>
}): React.JSX.Element {
  const getting = program.missing || program.step !== null
  return (
    <>
    <div className="lm-set-row" style={{ flexWrap: 'wrap' }}>
      <LumaBrand agent="codex" />
      <span>
        <b>ChatGPT</b>
        <small data-strong={account.state === 'limited' ? '' : undefined}>
          {busy ? '请在浏览器中登录，完成后将自动返回' : getting ? (program.step?.words ?? program.size) : words}
        </small>
      </span>
      {busy ? (
        <button
          type="button"
          className="lm-pill"
          onClick={() => void window.api.codexAccounts.cancelPendingLogin()}
        >
          取消
        </button>
      ) : getting ? (
        <ProgramGet program={program} signedIn={account.state === 'in' || account.state === 'limited'} />
      ) : account.state === 'out' || account.state === 'expired' ? (
        <button type="button" className="lm-pill" disabled={program.checking} onClick={start}>
          {account.state === 'out' ? '登录' : '重新登录'}
        </button>
      ) : account.state === 'checking' ? null : (
        <><em>已登录</em>{saved ? <ProviderAccountMenu saved={saved} /> : null}</>
      )}
      {getting && !busy ? <ProgramNote program={program} /> : null}
    </div>
    {saved ? <SavedAccountRows saved={saved} busy={busy} /> : null}
    </>
  )
}

/** The key can be put in or replaced, never read back. `first`: on the card, for someone who may not have one yet. */
function KeyRow({ provider, using, first, program, afterDownload, onSaved }: {
  provider: 'deepseek' | 'claude'
  using: boolean
  first: boolean
  program?: ModelProgram
  afterDownload?: React.MutableRefObject<(() => void) | null>
  onSaved: () => void
}): React.JSX.Element {
  const agent = provider === 'claude' ? 'claude' : 'dsh'
  const name = lumaAgentName(agent)
  const [choice, setChoice] = useState<LumaKey>()
  const saved = choice?.saved ?? null
  const update = (keys: LumaKey[]): void => setChoice(keys.find(item => item.provider === provider) ?? { provider, saved: false })
  const afterInstall = (next: () => void): void => {
    if (program?.missing && afterDownload) {
      afterDownload.current = next
      program.fetch()
    } else next()
  }
  const change = async (action: ClaudeAction): Promise<void> => {
    setBusy(true)
    setWrong('')
    try {
      update(await lumaKeys.claude(action))
      if (action !== 'logout') onSaved()
    } catch (error) {
      setWrong(lumaErrorWords(error))
    } finally {
      setBusy(false)
    }
  }
  const [editing, setEditing] = useState(false)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState('')
  useEffect(() => {
    lumaKeys.list().then(update, lumaError)
  }, [provider])
  const close = (): void => {
    setEditing(false)
    setKey('')
    setWrong('')
  }
  const save = async (): Promise<void> => {
    setBusy(true)
    setWrong('')
    try {
      const keys = await lumaKeys.set(provider, key.trim())
      update(keys)
      close()
      afterInstall(onSaved)
      toast.success('密钥已保存')
    } catch (error) {
      setWrong(lumaErrorWords(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="lm-set-row" style={{ flexWrap: 'wrap' }}>
      <LumaBrand agent={agent} />
      <span>
        <b>{name}</b>
        <small>
          {program ? <>运行官方 Claude Code。{program.missing ? (program.step?.words ?? program.size) : busy && !editing ? '正在处理，请查看官方窗口。' : choice?.mode === 'key' ? '使用密钥，按用量收费' : choice?.loggedIn ? '使用账号' : '未登录'}</> : saved === false
            ? '未填写密钥'
            : `${using ? '使用中。' : '备用。'}使用密钥，按用量收费`}
        </small>
      </span>
      {program && <ProgramNote program={program} />}
      {program?.step ? <ProgramGet program={program} signedIn /> : saved === null ? null : (
        <>
        {program && !editing && <>
          <button type="button" className="lm-pill" disabled={busy || program.checking}
            onClick={() => afterInstall(() => void change(choice?.loggedIn ? 'logout' : 'login'))}>
            {choice?.loggedIn ? '退出登录' : '登录'}
          </button>
          {choice?.loggedIn && choice.mode === 'key' &&
            <button type="button" className="lm-pill" disabled={busy || program.checking} onClick={() => afterInstall(() => void change('account'))}>使用账号</button>}
          {saved && (choice?.mode === 'account' || program.missing) &&
            <button type="button" className="lm-pill" disabled={busy || program.checking} onClick={() => afterInstall(() => void change('key'))}>使用密钥</button>}
        </>}
        <button
          type="button"
          className="lm-pill"
          disabled={busy}
          onClick={() => (editing ? close() : setEditing(true))}
        >
          {editing ? '取消' : saved ? '更换密钥' : '填写密钥'}
        </button>
        </>
      )}
      {editing ? (
        <form
          className="lm-code"
          onSubmit={(event) => {
            event.preventDefault()
            if (key.trim() && !busy) {
              void save()
            }
          }}
        >
          <input
            className="lm-box"
            type="password"
            value={key}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            aria-label={`新的 ${name} 密钥`}
            placeholder={first ? '粘贴密钥，保存后不再显示' : '粘贴新密钥，保存后不再显示'}
            onChange={(event) => setKey(event.target.value)}
          />
          <button type="submit" className="lm-big shrink-0 whitespace-nowrap" data-yes="" disabled={!key.trim() || busy || program?.checking}>
            保存
          </button>
        </form>
      ) : null}
      {editing && first && provider === 'deepseek' ? (
        <p className="text-xs" style={{ width: '100%', marginTop: 0 }}>可前往 platform.deepseek.com 创建密钥，按用量收费。</p>
      ) : null}
      {wrong ? (
        <p className="lm-wrong" role="alert" style={{ width: '100%', marginTop: 0 }}>
          {wrong}
        </p>
      ) : null}
    </div>
  )
}

export function useGoogleSignIn(account: LumaAccount, onSignedIn: () => void): {
  program: ModelProgram
  flow: ReturnType<typeof useAntigravityChatSignInControls>
  start: () => void
} {
  const flow = useAntigravityChatSignInControls({ owner: LUMA_HOME, disabled: false })
  // Only a sign-in begun here moves the Bot; an account that was there all along waits for its button.
  const begun = useRef(false)
  const start = (): void => {
    begun.current = true
    flow.start()
  }
  useEffect(() => {
    if (account.state === 'in' && begun.current) {
      begun.current = false
      onSignedIn()
    }
  })
  return { program: useModelProgram('antigravity', start), flow, start }
}

const GENERIC_GOOGLE_SIGN_IN_FAILED =
  /^(?:Sign-in failed\. Try again\.|Google sign-in for Antigravity failed\. Start sign-in again\.|登录失败，请重试。?)$/i
const CHINESE_TEXT = /[\u4e00-\u9fff]/
const GOOGLE_NETWORK_DETAIL =
  /\b(?:token exchange|dial tcp|proxyconnect|socks connect|bad gateway|connection refused|connection reset|i\/o timeout|context deadline|tls handshake|no such host|lookup\s+\S+|network|eof|502|503)\b/i

/** Maps an Antigravity sign-in error to clear Chinese while keeping any concrete cause detail. */
export function googleSignInFailureWords(raw: string | null | undefined, kind: 'flow' | 'code' = 'flow'): string {
  const text = (raw ?? '').trim()
  const fallback = kind === 'code' ? '登录码错误或已过期，请重试。' : '登录失败，请重试。'
  if (!text || GENERIC_GOOGLE_SIGN_IN_FAILED.test(text)) {
    return fallback
  }
  if (/Google didn't accept that code|invalid_grant/i.test(text)) {
    return '登录码无效或已过期，请重新点「登录」获取新码。'
  }
  if (/state mismatch/i.test(text)) {
    return '登录码与本次登录不匹配，请从最新打开的浏览器页面复制。'
  }
  if (/no longer active/i.test(text)) {
    return '本次登录已失效或超时，请重新点「登录」。'
  }
  if (/already sent/i.test(text)) {
    return '登录码已提交，请等待登录完成。'
  }
  if (/Wait for the Google sign-in link/i.test(text)) {
    return '请等待登录链接准备好后再粘贴登录码。'
  }
  if (/Paste the code Google shows/i.test(text)) {
    return '登录码格式不对，请完整复制网页显示的登录码后重试。'
  }
  if (/timed out|超时/i.test(text)) {
    return '登录已超时，请重新点「登录」。'
  }
  if (/was not approved|access_denied|denied access/i.test(text)) {
    return '未同意 Google 账号授权，请重新登录。'
  }
  if (/requires account verification/i.test(text)) {
    return 'Google 需要验证此 Google 账号，请完成验证后再重新登录。'
  }
  if (/billing plan/i.test(text)) {
    return '此 Google 账号需要先选择计费计划，当前暂无法在 Kopu 内完成选择。'
  }
  if (/unified Google session/i.test(text)) {
    return 'Antigravity 已有生效中的 Google 账号登录会话，请退出当前会话后再试。'
  }
  if (/eligible Antigravity subscription|SUBSCRIPTION_REQUIRED/i.test(text)) {
    return '此 Google 账号缺少可用的 Antigravity 订阅，请更换 Google 账号或升级后重试。'
  }
  if (/can't use Antigravity|ineligible|onboarding failed/i.test(text)) {
    return '此 Google 账号无法使用 Antigravity，请更换账号。'
  }
  if (/HTTP 407|proxy requires authentication/i.test(text)) {
    return '代理服务器需要验证（HTTP 407），请检查代理设置。'
  }
  if (/SOCKS4\/QUIC/i.test(text)) {
    return '当前代理协议不支持，请使用 HTTP、HTTPS 或 SOCKS5 代理。'
  }
  if (/different proxies/i.test(text)) {
    return 'Antigravity 登录需要走同一个代理，请在「设置 → 网络」填写 HTTP 代理。'
  }
  if (/more than one Google sign-in request/i.test(text)) {
    return '同时发起了多次登录，请重试。'
  }
  if (/already in progress|still stopping|switching accounts/i.test(text)) {
    return '上一次登录仍在处理中，请稍后再试。'
  }
  if (/not installed on this host/i.test(text)) {
    return '未找到 Antigravity 程序，请重启 Kopu 后重试。'
  }
  const startDetail = /^Could not start Antigravity sign-in:\s*(.+)$/i.exec(text)?.[1]?.trim()
  if (startDetail) {
    return `无法启动 Antigravity 登录：${startDetail.replaceAll('Orca', 'Kopu')}`
  }
  const failDetail = /^Google sign-in for Antigravity failed:\s*(.+?)(?:\.\s*Start sign-in again\.?)?$/i
    .exec(text)?.[1]
    ?.trim()
  if (failDetail) {
    const clean = failDetail.replaceAll('Orca', 'Kopu')
    return GOOGLE_NETWORK_DETAIL.test(failDetail)
      ? `无法连接 Antigravity 登录服务（${clean}），请检查网络或代理后重试。`
      : `Antigravity 登录失败：${clean}`
  }
  const clean = text.replaceAll('Orca', 'Kopu')
  if (CHINESE_TEXT.test(clean)) {
    return clean
  }
  return GOOGLE_NETWORK_DETAIL.test(text)
    ? `无法连接 Antigravity 登录服务（${clean}），请检查网络或代理后重试。`
    : `Antigravity 登录失败：${clean}`
}

function GoogleRow({
  account,
  words,
  signIn: { program, flow, start },
  saved
}: {
  account: LumaAccount
  words: string
  saved?: SavedAccounts
  signIn: ReturnType<typeof useGoogleSignIn>
}): React.JSX.Element {
  const [code, setCode] = useState('')
  const [wrong, setWrong] = useState('')
  const signedIn = account.state === 'in' || account.state === 'limited'
  const getting = !flow.signingIn && (program.missing || program.step !== null)
  const alertWords = wrong || (flow.alert && !flow.signingIn && !getting ? googleSignInFailureWords(flow.alert) : '')
  const verify = !wrong && !flow.signingIn && !getting ? flow.verification ?? null : null
  return (
    <>
    <div className="lm-set-row" style={{ flexWrap: 'wrap' }}>
      <LumaBrand agent="antigravity" />
      <span>
        <b>Antigravity</b>
        <small data-strong={account.state === 'limited' ? '' : undefined}>
          {flow.signingIn
            ? (flow.url
                ? '在浏览器中登录后，将登录码粘贴到此处'
                : flow.flow?.phase === 'verifying'
                  ? '正在验证登录码…'
                  : '正在准备登录…')
            : getting
              ? (program.step?.words ?? program.size)
              : account.state === 'out' || (account.state === 'checking' && flow.action === 'retry')
                ? '使用 Google 账号登录'
                : words}
        </small>
      </span>
      {flow.signingIn ? (
        <button type="button" className="lm-pill" disabled={flow.pending} onClick={flow.cancel}>
          取消
        </button>
      ) : getting ? (
        <ProgramGet program={program} signedIn={signedIn} />
      ) : signedIn ? (
        <><em>已登录</em>{saved ? <ProviderAccountMenu saved={saved} /> : null}</>
      ) : (
        <button
          type="button"
          className="lm-pill"
          disabled={flow.signInDisabled || program.checking}
          onClick={() => {
            setCode('')
            setWrong('')
            start()
          }}
        >
          登录
        </button>
      )}
      {flow.url ? (
        <form
          className="lm-code"
          onSubmit={(event) => {
            event.preventDefault()
            if (code.trim()) {
              setWrong('')
              flow.send(code.trim(), (reason) => setWrong(googleSignInFailureWords(reason, 'code')))
            }
          }}
        >
          <input
            className="lm-box min-w-0"
            value={code}
            autoComplete="off"
            aria-label="网页登录码"
            placeholder="粘贴登录码"
            onChange={(event) => setCode(event.target.value)}
          />
          <button
            type="submit"
            className="lm-big shrink-0 whitespace-nowrap"
            data-yes=""
            disabled={!code.trim() || flow.pending}
          >
            登录
          </button>
        </form>
      ) : null}
      {getting ? <ProgramNote program={program} /> : null}
      {alertWords ? (
        <p className="lm-wrong" role="alert" style={{ width: '100%', marginTop: 0 }}>
          {alertWords}
          {verify ? (
            <button
              type="button"
              style={{
                marginLeft: 8,
                textDecoration: 'underline',
                background: 'none',
                border: 0,
                padding: 0,
                color: 'inherit',
                cursor: 'pointer',
                font: 'inherit'
              }}
              onClick={() => void window.api.shell.openUrl(verify.href)}
            >
              {verify.kind === 'verify' ? '前往验证' : '查看说明'}
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
    {saved ? <SavedAccountRows saved={saved} busy={flow.signingIn || flow.pending} /> : null}
    </>
  )
}
