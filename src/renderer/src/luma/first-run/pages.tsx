// 每一页的字和按钮。走到哪一页、按了以后做什么在 FirstRun.tsx。
import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { LumaBrand } from '../bots/LumaBrand'
import { colors, shapes, type BotLook } from './shared-avatar'
import { ShapeFace } from './BotView'
import { Words } from './FirstRunFrame'
import { Check, Dice, Eye, Out, Shut } from './icons'
import { COLOR_NAMES, FINISHES, NAMES, withShape } from './look'
import { googleSignInFailureWords } from '../pages/Accounts'
import type { Linking, LoginAi } from './use-linking'

export type Ai = LoginAi | 'dsh'
export const AIS: readonly { id: Ai; name: string; need: string; small?: string }[] = [
  { id: 'codex', name: 'ChatGPT', need: '登录你的 ChatGPT 账号' },
  { id: 'antigravity', name: 'Antigravity', need: '使用 Google 账号登录' },
  { id: 'dsh', name: 'DeepSeek', need: '使用密钥，按用量收费' }
]
export const aiName = (id: Ai): string => AIS.find((ai) => ai.id === id)!.name
const DEEPSEEK_KEYS = 'https://platform.deepseek.com/api_keys'
const openPage = (url: string): void => void window.api.shell.openUrl(url)

const Go = ({ disabled, onClick, children }: { disabled?: boolean; onClick: () => void; children: ReactNode }): React.JSX.Element => (
  <button type="button" className="lm-fr-go" disabled={disabled} onClick={onClick}>
    {children}
  </button>
)
const Small = ({ onClick, children }: { onClick: () => void; children: ReactNode }): React.JSX.Element => (
  <button type="button" className="lm-fr-small" onClick={onClick}>
    {children}
  </button>
)

/** 左右键在一组里走，走到哪个就选哪个。 */
function walk(event: KeyboardEvent<HTMLElement>): void {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
  if (!step) {
    return
  }
  event.preventDefault()
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=radio]')]
  const next = all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]
  next?.focus()
  next?.click()
}
const radio = (on: boolean): { type: 'button'; role: 'radio'; 'aria-checked': boolean; tabIndex: number } => ({
  type: 'button',
  role: 'radio',
  'aria-checked': on,
  tabIndex: on ? 0 : -1
})

export function NamePage({ name, look, dark, onName, onLook, onNext, onSkip }: {
  name: string
  look: BotLook
  dark: boolean
  onName: (name: string) => void
  onLook: (look: BotLook) => void
  onNext: () => void
  onSkip: () => void
}): React.JSX.Element {
  const another = (): void => {
    const rest = NAMES.filter((given) => given !== (name || NAMES[0]))
    onName(rest[Math.floor(Math.random() * rest.length)]!)
  }
  return (
    <>
      <Words title="设置 Bot 名称" sub="选择形象和颜色" />
      <div className="lm-fr-body">
        <form
          className="lm-fr-field"
          onSubmit={(event) => {
            event.preventDefault()
            onNext()
          }}
        >
          <input value={name} maxLength={12} autoComplete="off" spellCheck={false} aria-label="名称" placeholder={NAMES[0]} onChange={(event) => onName(event.target.value)} />
          <button type="button" aria-label="随机名称" onClick={another}>
            <Dice />
          </button>
        </form>
        <div className="lm-fr-shapes" role="radiogroup" aria-label="形状" onKeyDown={walk}>
          {shapes.map((shape) => (
            <button key={shape.id} {...radio(look.shape === shape.id)} aria-label={shape.name} title={shape.name} onClick={() => onLook(withShape(look, shape.id))}>
              <ShapeFace look={withShape(look, shape.id)} dark={dark} selected={look.shape === shape.id} />
            </button>
          ))}
        </div>
        <div className="lm-fr-colors" role="radiogroup" aria-label="颜色" onKeyDown={walk}>
          {colors.map((color) => (
            <button
              key={color.id}
              {...radio(look.color === color.id)}
              aria-label={COLOR_NAMES[color.id]}
              title={COLOR_NAMES[color.id]}
              style={{ '--c': dark ? color.dark : color.light } as React.CSSProperties}
              onClick={() => onLook({ ...look, color: color.id })}
            />
          ))}
        </div>
        <div className="lm-fr-finish" role="radiogroup" aria-label="材质" onKeyDown={walk}>
          {FINISHES.map(([finish, words]) => (
            <button key={finish} {...radio(look.finish === finish)} onClick={() => onLook({ ...look, finish })}>
              {words}
            </button>
          ))}
        </div>
      </div>
      <Go onClick={onNext}>继续</Go>
      <Small onClick={onSkip}>跳过</Small>
    </>
  )
}

export function AiPage({ bot, ai, linking, onPick, onGo, onLater }: {
  bot: string
  ai: Ai | null
  linking: Record<LoginAi, Linking>
  onPick: (ai: Ai) => void
  onGo: () => void
  onLater: () => void
}): React.JSX.Element {
  const link = ai && ai !== 'dsh' ? linking[ai] : null
  const missing = link?.program.missing === true
  return (
    <>
      <Words title={`为${bot}选择 AI`} sub={missing && link ? `${link.program.size}，从官方网站下载` : '使用个人账号，可随时切换'} />
      <div className="lm-fr-body" role="radiogroup" aria-label="选择 AI" onKeyDown={walk}>
        {AIS.map(({ id, name, need, small }, index) => (
          <button key={id} {...radio(ai === id)} tabIndex={ai === id || (!ai && index === 0) ? 0 : -1} className="lm-fr-ai" onClick={() => onPick(id)}>
            <LumaBrand agent={id} />
            <span>
              <b>{name}</b>
              <small>{need}</small>
              {small ? <small>{small}</small> : null}
            </span>
            <i className="lm-fr-check">
              <Check />
            </i>
          </button>
        ))}
      </div>
      <Go disabled={!ai || link?.checking === true} onClick={onGo}>
        {!ai ? '请选择' : ai === 'dsh' ? '填写密钥' : link?.checking ? '正在检查…' : missing ? `下载 ${aiName(ai)}` : link?.signedIn ? `使用 ${aiName(ai)}` : `登录 ${aiName(ai)}`}
      </Go>
      <Small onClick={onLater}>稍后选择</Small>
    </>
  )
}

export function GetPage({ bot, ai, link, onAgain, onOther, onLater }: {
  bot: string
  ai: LoginAi
  link: Linking
  onAgain: () => void
  onOther: () => void
  onLater: () => void
}): React.JSX.Element {
  const { phase, program, code } = link
  const name = aiName(ai)
  switch (phase) {
    case 'load': {
      const percent = program.step?.percent ?? null
      return (
        <>
          <Words title={`正在下载 ${name}`} sub="下载完成后继续登录" />
          <div className="lm-fr-body">
            <div className="lm-fr-get">
              <progress aria-label="下载进度" {...(percent === null ? {} : { value: percent, max: 100 })} />
              {percent === null ? null : <b>{percent}%</b>}
            </div>
            <p className="lm-fr-how">{program.step?.words ?? '正在准备…'}</p>
          </div>
          <Small onClick={onOther}>取消</Small>
        </>
      )
    }
    case 'broke':
      return (
        <>
          <Words title="下载失败" sub="请检查网络后重试" />
          <div className="lm-fr-body">
            <p className="lm-fr-bad" role="alert">
              {program.wrong}
            </p>
          </div>
          <Go onClick={onAgain}>重试</Go>
          <Small onClick={onOther}>更换 AI</Small>
        </>
      )
    case 'login':
      return (
        <>
          <Words title="在浏览器中登录" sub={`即将打开 ${name} 的登录页`} />
          <div className="lm-fr-body">
            {code ? (
              <Code code={code} />
            ) : (
              <p className="lm-fr-how">
                登录后返回此处，系统将自动连接。
                <br />
                仅在登录网页输入账号和密码，应用无法查看。
              </p>
            )}
          </div>
          <Small onClick={onLater}>稍后登录</Small>
        </>
      )
    case 'ready':
    case 'again':
      return (
        <>
          <Words title={phase === 'again' ? '未登录' : '登录账号'} sub={phase === 'again' ? (link.alert ? '请查看下方原因后重试' : '登录页面可能已关闭，请重试') : `登录 ${name}，${bot}即可开始对话`} />
          <div className="lm-fr-body">
            {phase === 'again' && link.alert ? (
              <p className="lm-fr-bad" role="alert">
                {link.alert}
                {link.verification ? (
                  <button type="button" className="lm-fr-link" onClick={() => openPage(link.verification!.href)}>
                    {link.verification.kind === 'verify' ? '前往验证' : '查看说明'}
                  </button>
                ) : null}
              </p>
            ) : null}
          </div>
          <Go onClick={onAgain}>{program.missing ? '继续下载' : phase === 'again' ? '重试' : '登录'}</Go>
          <Small onClick={onLater}>稍后登录</Small>
        </>
      )
  }
}

/** Antigravity 登好以后网页上给一串码，要贴回来。 */
function Code({ code }: { code: NonNullable<Linking['code']> }): React.JSX.Element {
  const [value, setValue] = useState('')
  const [wrong, setWrong] = useState('')
  return (
    <form
      style={{ display: 'grid', gap: 8 }}
      onSubmit={(event) => {
        event.preventDefault()
        if (value.trim() && !code.busy) {
          setWrong('')
          code.send(value.trim(), (reason) => setWrong(googleSignInFailureWords(reason, 'code')))
        }
      }}
    >
      <p className="lm-fr-how">
        登录后，网页将显示<b>登录码</b>，请复制并粘贴到此处。
        <button type="button" className="lm-fr-link" onClick={() => openPage(code.url)}>
          重新打开登录页
        </button>
      </p>
      <span className="lm-fr-field" {...(wrong ? { 'data-wrong': '' } : {})}>
        <input value={value} autoComplete="off" spellCheck={false} aria-label="登录码" placeholder="粘贴登录码" onChange={(event) => setValue(event.target.value)} />
      </span>
      <p className="lm-fr-no" role="alert">
        {wrong}
      </p>
      <button type="submit" className="lm-fr-go" disabled={!value.trim() || code.busy}>
        {code.busy ? '正在登录…' : '登录'}
      </button>
    </form>
  )
}

export function KeyPage({ busy, wrong, onChange, onLink, onLater }: {
  busy: boolean
  wrong: string
  onChange: () => void
  onLink: (key: string) => void
  onLater: () => void
}): React.JSX.Element {
  const [key, setKey] = useState('')
  const [seen, setSeen] = useState(false)
  return (
    <>
      <Words title="填写密钥" sub="使用密钥连接 DeepSeek" />
      <form
        id="first-key"
        className="lm-fr-body"
        onSubmit={(event) => {
          event.preventDefault()
          if (key.trim() && !busy) {
            onLink(key.trim())
          }
        }}
      >
        <button type="button" className="lm-fr-plain" onClick={() => openPage(DEEPSEEK_KEYS)}>
          前往 DeepSeek 获取密钥 <Out />
        </button>
        <p className="lm-fr-how">
          登录后选择<b>创建 API key</b>，将生成的密钥复制到下方。
        </p>
        <span className="lm-fr-field" {...(wrong ? { 'data-wrong': '' } : {})}>
          <input
            type={seen ? 'text' : 'password'}
            value={key}
            readOnly={busy}
            autoComplete="off"
            spellCheck={false}
            aria-label="密钥"
            placeholder="粘贴密钥"
            onChange={(event) => {
              setKey(event.target.value)
              onChange()
            }}
          />
          <button type="button" aria-label={seen ? '隐藏密钥' : '显示密钥'} aria-pressed={seen} onClick={() => setSeen(!seen)}>
            {seen ? <Shut /> : <Eye />}
          </button>
        </span>
        <p className="lm-fr-no" role="alert">
          {wrong}
        </p>
      </form>
      <button type="submit" form="first-key" className="lm-fr-go" disabled={!key.trim() || busy}>
        {busy ? '正在连接…' : '连接'}
      </button>
      <Small onClick={onLater}>稍后填写</Small>
    </>
  )
}

export function DonePage({ bot, ai, linked, busy, onEnter, onNow }: {
  bot: string
  ai: Ai | null
  linked: boolean
  busy: boolean
  onEnter: () => void
  onNow: () => void
}): React.JSX.Element {
  const step = ai === 'dsh' ? '填写密钥' : ai ? '登录' : '选择 AI'
  return (
    <>
      <Words title={linked ? '完成' : '稍后连接'} sub={linked ? `${bot}已就绪` : `${step}后，${bot}即可开始对话`} />
      <div className="lm-fr-body">
        {ai ? (
          <div className="lm-fr-ai">
            <LumaBrand agent={ai} />
            <span>
              <b>{aiName(ai)}</b>
              <small>{linked ? '已连接' : ai === 'dsh' ? '未填写密钥' : '未登录'}</small>
            </span>
            {linked ? (
              <i className="lm-fr-check" data-yes="">
                <Check />
              </i>
            ) : null}
          </div>
        ) : null}
      </div>
      <Go disabled={busy} onClick={onEnter}>
        {linked ? '开始对话' : '进入应用'}
      </Go>
      {linked ? <span className="lm-fr-small" /> : <Small onClick={onNow}>{ai === 'dsh' ? '填写密钥' : ai ? '立即登录' : '立即选择'}</Small>}
    </>
  )
}
