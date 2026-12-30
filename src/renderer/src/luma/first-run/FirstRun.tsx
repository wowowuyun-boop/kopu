// 第一次打开的那几页：开场放完落到「欢迎」，起名和样子、选 AI、下载登录或填密钥、好了，然后小窗口长成平常的样子。
// 软件自己已经在下面画好了，这里只是盖在上面；做完整块拿掉。选的东西到最后一步才存，密钥和登录除外，它们当场就要真的试。
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { updateBot } from '@/lib/bot-catalog'
import type { Bot } from '../../../../shared/bot-types'
import { lumaFaces, lumaKeys } from '../backend/luma-calls'
import { CUB_FACES } from '../cub/cub-shapes'
import { setCubColor, setCubMaterial } from '../cub/BloubCub'
import { bodyColor, shapeId } from './shared-avatar'
import { askHello, lumaError, lumaErrorWords } from '../bots/bot-actions'
import { isLumaDark } from '../state/look'
import { showOpening } from '../welcome/opening-handoff'
import type { BotLook, BotPlay } from './shared-avatar'
import { BotView, type BotHands } from './BotView'
import { FirstRunFrame, Hello } from './FirstRunFrame'
import { Back } from './icons'
import { botSink, botSize, sceneHeight, type FirstPage } from './layout'
import { FROG, keepLook, NAMES } from './look'
import { AiPage, DonePage, GetPage, KeyPage, NamePage, type Ai } from './pages'
import { useLinking, type LinkPhase, type LoginAi } from './use-linking'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
/** 存东西再慢，也不把人关在这里。 */
const SAVE_MS = 6000

const BACK: Partial<Record<FirstPage, FirstPage>> = { name: 'hello', ai: 'name', key: 'ai' }
const LINK_LOOK: Record<LinkPhase, { play: BotPlay; wire: string }> = {
  load: { play: { state: 'work' }, wire: 'flow' },
  login: { play: { state: 'think' }, wire: 'flow' },
  ready: { play: { mood: 'smile' }, wire: '' },
  broke: { play: { mood: 'concern' }, wire: 'cut' },
  again: { play: { mood: 'concern' }, wire: 'cut' }
}

function useWindowSize(): { width: number; height: number } {
  const [size, setSize] = useState({ width: innerWidth, height: innerHeight })
  useEffect(() => {
    const read = (): void => setSize({ width: innerWidth, height: innerHeight })
    addEventListener('resize', read)
    return () => removeEventListener('resize', read)
  }, [])
  return size
}

async function save(bot: Bot, name: string, look: BotLook, ai: Ai | null): Promise<void> {
  await updateBot(bot, { name, ...(ai ? { agent: ai } : {}) })
  const shape = shapeId(look.shape)
  await lumaFaces.set(bot.id, CUB_FACES[shape])
  setCubMaterial(shape, look.finish)
  setCubColor(shape, bodyColor(look))
  keepLook(bot.id, look)
}

/** `rehearsal`：在有自己 Bot 的那份上试看，什么都不下、不登录、不存。 */
export function FirstRun({ bot, rehearsal, onDone }: { bot: Bot | null; rehearsal: boolean; onDone: () => void }): React.JSX.Element {
  const [page, setPage] = useState<FirstPage>('hello')
  const [arrived, setArrived] = useState(false)
  const [still, setStill] = useState(true)
  const [name, setName] = useState('')
  const [look, setLook] = useState(FROG)
  const [ai, setAi] = useState<Ai | null>(null)
  const [asked, setAsked] = useState<LoginAi | null>(null)
  const [linked, setLinked] = useState(false)
  const [keyBusy, setKeyBusy] = useState(false)
  const [keyWrong, setKeyWrong] = useState('')
  const [leaving, setLeaving] = useState<'' | 'leaving' | 'gone'>('')
  const hands = useRef<BotHands>(null)
  const cover = useRef<HTMLDivElement>(null)
  const { width, height } = useWindowSize()
  const called = name.trim() || NAMES[0]
  const dark = isLumaDark()

  useEffect(() => showOpening(() => setArrived(true)), [])
  // 下面的软件这会儿不能点，也不该被键盘走进去。
  useLayoutEffect(() => {
    const root = document.getElementById('root')
    root?.setAttribute('inert', '')
    return () => root?.removeAttribute('inert')
  }, [])
  const show = useCallback((next: FirstPage) => {
    setStill(false)
    setPage(next)
  }, [])
  useEffect(() => {
    if (arrived && !still) {
      cover.current?.querySelector('h1')?.focus({ preventScroll: true })
    }
  }, [arrived, still, page])

  const link = useLinking(asked, (which) => {
    // 走开了又登上的，也算登上，但只有还停在那一页才往下翻。
    if (which === asked) {
      setAsked(null)
      setLinked(true)
      show('done')
    }
  })
  const act = (gesture: Parameters<BotHands['act']>[0]): void => hands.current?.act(gesture)
  useEffect(() => {
    if (page !== 'done' || !linked) {
      return
    }
    const timer = setTimeout(() => hands.current?.act('laugh'), 260)
    return () => clearTimeout(timer)
  }, [page, linked])

  const later = (): void => {
    if (asked) {
      link[asked].cancel()
    }
    setAsked(null)
    setLinked(false)
    show('done')
  }
  const begin = (which: LoginAi): void => {
    if (rehearsal) {
      later()
    } else if (link[which].signedIn) {
      setLinked(true)
      show('done')
    } else {
      setAsked(which)
      show('get')
      link[which].go()
    }
  }
  const tryKey = async (key: string): Promise<void> => {
    setKeyWrong('')
    if (rehearsal) {
      later()
      return
    }
    setKeyBusy(true)
    try {
      // 先真的去问一次 DeepSeek，它认了才存。
      await lumaKeys.link('deepseek', key)
      setLinked(true)
      show('done')
    } catch (error) {
      setKeyWrong(lumaErrorWords(error))
      act('shake')
    } finally {
      setKeyBusy(false)
    }
  }
  const enter = async (): Promise<void> => {
    if (leaving) {
      return
    }
    setLeaving('leaving')
    if (bot && !rehearsal) {
      await Promise.race([save(bot, called, look, linked ? ai : null).then(() => (linked ? askHello(bot) : undefined)).catch(lumaError), wait(SAVE_MS)])
    }
    // 小窗口先只剩一张纸，长大的时候就没有字跟着被拉。
    await wait(160)
    await window.api.lumaOpening?.grow().catch(() => {})
    await wait(360)
    setLeaving('gone')
    await wait(280)
    onDone()
  }

  const phase = asked ? link[asked].phase : 'load'
  const { play, wire }: { play: BotPlay; wire: string } =
    page === 'get' ? LINK_LOOK[phase]
    : page === 'key' ? (keyBusy ? { play: { state: 'think' }, wire: 'flow' } : keyWrong ? { play: { mood: 'concern' }, wire: 'cut' } : { play: { state: 'listen' }, wire: '' })
    : page === 'name' ? { play: { state: 'listen' }, wire: '' }
    : page === 'done' ? { play: { mood: 'smile' }, wire: linked ? 'linked' : '' }
    : { play: {}, wire: '' }
  const size = botSize(page, height)
  const beside = ai !== null && page !== 'hello' && page !== 'name'
  const mateLeft = Math.max(16, width / 2 + 58 - size * 0.38 - 92)
  const mateBottom = Math.max(8, Math.min(66, sceneHeight(page, height) - 62))
  const back = BACK[page]

  return createPortal(
    <div ref={cover} className="lm-fr-cover" {...(still ? { 'data-still': '' } : {})} {...(leaving ? { 'data-leaving': '' } : {})} {...(leaving === 'gone' ? { 'data-gone': '' } : {})}>
      <FirstRunFrame
        page={page}
        scene={sceneHeight(page, height)}
        over={
          <div style={{ position: 'absolute', inset: 0, '--bx': beside ? 'calc(50% + 58px)' : '50%' } as React.CSSProperties}>
            {back ? (
              <button type="button" className="lm-fr-back" aria-label="返回上一步" disabled={keyBusy} onClick={() => show(back)}>
                <Back />
              </button>
            ) : null}
            {beside ? (
              <>
                <span className="lm-fr-mate" style={{ left: mateLeft, bottom: mateBottom }} aria-hidden>
                  <AgentIcon agent={ai === 'antigravity' ? 'gemini' : ai} size={26} />
                </span>
                <svg className="lm-fr-wire" data-wire={wire} viewBox="0 0 64 30" style={{ left: mateLeft + 60, bottom: mateBottom + 10 }} aria-hidden>
                  <path d="M2 14q26 -14 58 8" />
                </svg>
              </>
            ) : null}
            <BotView look={look} play={{ ...play, dark, paused: !arrived }} size={size} sink={botSink(size)} hands={hands} />
          </div>
        }
      >
        {page === 'hello' ? (
          <Hello onStart={() => show('name')} />
        ) : page === 'name' ? (
          <NamePage
            name={name}
            look={look}
            dark={dark}
            onName={setName}
            onLook={(next) => {
              setLook(next)
              if (next.shape !== look.shape) {
                act('hop')
              }
            }}
            onNext={() => {
              show('ai')
              act('hop')
            }}
            onSkip={() => {
              setName('')
              setLook(FROG)
              show('ai')
            }}
          />
        ) : page === 'ai' ? (
          <AiPage
            bot={called}
            ai={ai}
            linking={link}
            onPick={(next) => {
              if (next !== ai) {
                setAi(next)
                setLinked(false)
                act('nod')
              }
            }}
            onGo={() => (ai === 'dsh' ? show('key') : ai && begin(ai))}
            onLater={() => {
              setAi(null)
              later()
            }}
          />
        ) : page === 'get' && asked ? (
          <GetPage
            key={phase}
            bot={called}
            ai={asked}
            link={link[asked]}
            onAgain={() => link[asked].go()}
            onOther={() => {
              link[asked].cancel()
              setAsked(null)
              show('ai')
            }}
            onLater={later}
          />
        ) : page === 'key' ? (
          <KeyPage busy={keyBusy} wrong={keyWrong} onChange={() => setKeyWrong('')} onLink={(key) => void tryKey(key)} onLater={later} />
        ) : (
          <DonePage
            bot={called}
            ai={ai}
            linked={linked}
            busy={leaving !== ''}
            onEnter={() => void enter()}
            onNow={() => (ai === 'dsh' ? show('key') : ai && !rehearsal ? begin(ai) : show('ai'))}
          />
        )}
      </FirstRunFrame>
      {rehearsal ? <p className="lm-fr-sr">预览模式：不会下载、登录或保存数据</p> : null}
    </div>,
    document.body
  )
}
