// 聊天右边的 Bot 资料栏：独立白色圆角卡片，点左上角 Bot 或右键菜单展开，所有改动自动保存。
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useLumaAgentMenu } from '../backend/agent-menu'
import type { Bot, BotAgent } from '../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { gistOf } from '../../../../shared/luma/bot-duty'
import type { LumaFace } from '../../../../shared/luma/faces'
import type { LumaBotCard } from '../../../../shared/luma/views'
import { useLumaAccounts } from '../backend/accounts'
import { useBook } from '../backend/book-calls'
import { readBotCard, useLumaFaces } from '../backend/luma-calls'
import { useLumaModels } from '../backend/models'
import { useLumaTimers } from '../backend/timers'
import { useLumaPic } from '../cub/use-faces'
import { LumaIcon } from '../icons'
import { useRemoveBot } from '../shell/use-bot-menu'
import { notifyLumaPurpose } from '../state/panel'
import { pageTurned, usePanelPage } from '../state/panel-page'
import { showLumaPage } from '../state/view'
import type { FaceChoice } from './bot-draft'
import { formatAwaySaveFailure, type BotPanelPatch } from './bot-panel-save'
import { botSaver } from './bot-saver'
import { effortAfter } from './efforts'
import { BotFace } from './BotFace'
import { BotMemoryContent } from './BotMemory'
import { BotModel } from './BotModel'
import { PanelPlace } from '../place/PanelPlace'
import { useLumaPlace } from '../place/use-place'
import { BotRules } from './BotRules'
import { BotSkills } from './BotSkills'
import { SavedMark } from './SavedMark'

type SubView = 'memory' | 'skills' | 'rules' | 'timers' | null
type SubDir = 'none' | 'forward' | 'back'
type SavedSlot = 'name' | 'purpose' | 'face' | 'model'
export type PanelEnterMode = 'idle' | 'open' | 'switch'

const SUB_TITLE: Record<Exclude<SubView, null>, string> = {
  memory: '记忆',
  skills: '技能',
  rules: '规则',
  timers: '定时任务'
}

const SAVED_MARK_MS = 1280

export function LumaBotPanel({
  bot,
  open,
  overlay,
  bare = false,
  enterMode,
  enterSeq = 0,
  onBackToToday,
  onClose
}: {
  bot: Bot
  open: boolean
  overlay: boolean
  /** True when LumaShell owns the outer persistent .lm-right-card container. */
  bare?: boolean
  enterMode?: PanelEnterMode
  enterSeq?: number
  onBackToToday?: (() => void) | undefined
  onClose: () => void
}): React.JSX.Element {
  const faces = useLumaFaces()
  const used: readonly LumaFace[] = Object.values(faces.value?.faces ?? {})
  const effectiveMode: PanelEnterMode = open ? (enterMode ?? 'idle') : 'idle'

  const body = (
    <PanelBody
      key={bot.id}
      bot={bot}
      used={used}
      open={open}
      overlay={overlay}
      enterMode={effectiveMode}
      enterSeq={enterSeq}
      onBackToToday={onBackToToday}
      onClose={onClose}
    />
  )

  if (bare) {
    return body
  }

  return (
    <aside
      className="lm-right-card"
      aria-label={`${bot.name}的资料`}
      aria-hidden={!open || undefined}
      data-open={open ? '' : undefined}
      data-over={overlay ? '' : undefined}
      inert={!open || undefined}
    >
      {body}
    </aside>
  )
}

function PanelBody({
  bot,
  used,
  open,
  overlay,
  enterMode,
  enterSeq,
  onBackToToday,
  onClose
}: {
  bot: Bot
  used: readonly LumaFace[]
  open: boolean
  overlay: boolean
  enterMode: PanelEnterMode
  enterSeq: number
  onBackToToday?: (() => void) | undefined
  onClose: () => void
}): React.JSX.Element {
  const own = useLumaPic(bot)
  const menu = useLumaAgentMenu(LOCAL_EXECUTION_HOST_ID, true, bot.agent, true)
  const accounts = useLumaAccounts()
  const remove = useRemoveBot()
  const { timers } = useLumaTimers()
  const { place } = useLumaPlace(bot.id, bot.name)

  const book = useBook(bot.id, `${bot.permissionMode ?? ''} ${place?.level ?? ''} ${bot.agent}`)
  const [card, setCard] = useState<LumaBotCard | 'failed' | null>(null)
  const [subNav, setSubNav] = useState<{ view: SubView; dir: SubDir; seq: number }>({
    view: null,
    dir: 'none',
    seq: 0
  })
  const sub = subNav.view
  const [wrong, setWrong] = useState('')

  // Local optimistic values for immediate feedback; reverted on save failure.
  const [nameInput, setNameInput] = useState(bot.name)
  const [purposeInput, setPurposeInput] = useState('')
  const [purposeOpen, setPurposeOpen] = useState(false)
  const [savedPurpose, setSavedPurpose] = useState('')
  const [faceChoice, setFaceChoice] = useState<FaceChoice | null>(null)
  const [modelState, setModelState] = useState<{
    agent: BotAgent | undefined
    model: string | undefined
    effort: string | undefined
  }>({
    agent: bot.agent,
    model: bot.launch?.model,
    effort: bot.launch?.options?.effort
  })
  const models = useLumaModels(modelState.agent ?? null)
  const [savedMarks, setSavedMarks] = useState<Partial<Record<SavedSlot, number>>>({})

  const savedTimersRef = useRef(new Map<SavedSlot, number>())
  const savedSeqRef = useRef(0)

  const flashSaved = useCallback((slots: readonly SavedSlot[]) => {
    if (!mountedRef.current || slots.length === 0) {
      return
    }
    for (const slot of slots) {
      const nextSeq = ++savedSeqRef.current
      const prevTimer = savedTimersRef.current.get(slot)
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer)
      }
      setSavedMarks((prev) => ({ ...prev, [slot]: nextSeq }))
      const id = window.setTimeout(() => {
        savedTimersRef.current.delete(slot)
        if (!mountedRef.current) return
        setSavedMarks((prev) => {
          if (prev[slot] !== nextSeq) return prev
          const copy = { ...prev }
          delete copy[slot]
          return copy
        })
      }, SAVED_MARK_MS)
      savedTimersRef.current.set(slot, id)
    }
  }, [])

  const openSub = useCallback((next: Exclude<SubView, null>) => {
    setSubNav((prev) => ({ view: next, dir: 'forward', seq: prev.seq + 1 }))
  }, [])

  const closeSub = useCallback(() => {
    setSubNav((prev) => (prev.view ? { view: null, dir: 'back', seq: prev.seq + 1 } : prev))
  }, [])

  // Asked for from the chat: straight to that page, with that line lit up.
  const page = usePanelPage(bot.id)
  const [look, setLook] = useState<string | null>(null)
  useEffect(() => {
    if (open && page) {
      setLook(page.look)
      openSub(page.page)
      pageTurned(page.seq)
    }
  }, [open, page, openSub])

  const mountedRef = useRef(true)
  const askingRef = useRef(false)
  const setAsking = useCallback((asking: boolean) => {
    askingRef.current = asking
  }, [])
  const nameFocusedRef = useRef(false)
  const purposeFocusedRef = useRef(false)
  const cancellingNameRef = useRef(false)
  const cancellingPurposeRef = useRef(false)
  const flushedRef = useRef<{ name: string | null; purpose: string | null }>({
    name: null,
    purpose: null
  })

  // Always hold the latest captured values for flushing on unmount / Bot switch / panel close.
  const latestRef = useRef({
    bot,
    savedPurpose,
    nameInput,
    purposeInput,
    cardReady: false
  })
  latestRef.current = {
    bot,
    savedPurpose,
    nameInput,
    purposeInput,
    cardReady: card !== null && card !== 'failed'
  }

  // Sync external updates (e.g. from backend refresh) when user isn't actively typing.
  useEffect(() => {
    if (!nameFocusedRef.current) {
      setNameInput(bot.name)
    }
  }, [bot.name])

  useEffect(() => {
    setModelState({
      agent: bot.agent,
      model: bot.launch?.model,
      effort: bot.launch?.options?.effort
    })
  }, [bot.agent, bot.launch?.model, bot.launch?.options?.effort])

  const readCard = useCallback(async () => {
    try {
      const next = await readBotCard(bot.id)
      if (!mountedRef.current) return
      setCard(next)
      setSavedPurpose(next.purpose)
      if (!purposeFocusedRef.current) {
        setPurposeInput(next.purpose)
      }
    } catch (error) {
      console.error('[luma] a Bot could not be read', error)
      if (mountedRef.current) {
        setCard('failed')
      }
    }
  }, [bot.id])

  useEffect(() => {
    mountedRef.current = true
    void readCard()
    return () => {
      mountedRef.current = false
      savedTimersRef.current.forEach((id) => window.clearTimeout(id))
      savedTimersRef.current.clear()
    }
  }, [readCard])

  // Commit a partial patch to the per-Bot serialized queue, bound to this exact bot.
  const commit = useCallback(
    async (
      patch: BotPanelPatch,
      slots: readonly SavedSlot[],
      onFailRevert?: (base: { bot: Bot; purpose: string }) => void
    ): Promise<void> => {
      const snap = { bot: latestRef.current.bot, purpose: latestRef.current.savedPurpose }
      const targetName = snap.bot.name
      if (mountedRef.current) {
        setWrong('')
      }
      const res = await botSaver.enqueue(snap, patch)
      if (res.ok) {
        if (patch.purpose !== undefined) {
          notifyLumaPurpose(res.botId, res.snapshot.purpose)
          if (mountedRef.current) {
            setSavedPurpose(res.snapshot.purpose)
            if (!purposeFocusedRef.current) {
              setPurposeInput(res.snapshot.purpose)
            }
          }
        }
        if (patch.name !== undefined && mountedRef.current && !nameFocusedRef.current) {
          setNameInput(res.snapshot.bot.name)
        }
        if ((patch.face !== undefined || patch.picture !== undefined) && mountedRef.current) {
          setFaceChoice(null)
        }
        flashSaved(slots)
      } else if (res.reverted) {
        if (mountedRef.current) {
          setWrong(res.error)
          onFailRevert?.(res.base)
        } else {
          toast.error(formatAwaySaveFailure(targetName, res.error))
        }
      }
    },
    [flashSaved]
  )

  // Flush any dirty inline name/intro edits if switching Bots, closing the panel, unmounting, or closing the window.
  const flushInline = useCallback(() => {
    const { bot: b, savedPurpose: sp, nameInput: ni, purposeInput: pi, cardReady } = latestRef.current
    const targetName = b.name
    const trimmedName = ni.trim()
    if (trimmedName && trimmedName !== b.name && flushedRef.current.name !== trimmedName) {
      flushedRef.current.name = trimmedName
      void botSaver.enqueue({ bot: b, purpose: sp }, { name: trimmedName }).then((res) => {
        if (!res.ok && res.reverted) {
          flushedRef.current.name = null
          if (mountedRef.current) {
            setWrong(res.error)
            setNameInput(res.base.bot.name)
          } else {
            toast.error(formatAwaySaveFailure(targetName, res.error))
          }
        }
      })
    }
    const trimmedPurpose = pi.trim()
    if (cardReady && trimmedPurpose !== sp.trim() && flushedRef.current.purpose !== trimmedPurpose) {
      flushedRef.current.purpose = trimmedPurpose
      void botSaver.enqueue({ bot: b, purpose: sp }, { purpose: trimmedPurpose }).then((res) => {
        if (res.ok) {
          notifyLumaPurpose(res.botId, res.snapshot.purpose)
        } else if (res.reverted) {
          flushedRef.current.purpose = null
          if (mountedRef.current) {
            setWrong(res.error)
            setSavedPurpose(res.base.purpose)
            setPurposeInput(res.base.purpose)
          } else {
            toast.error(formatAwaySaveFailure(targetName, res.error))
          }
        }
      })
    }
  }, [])

  // Flush when closing the panel, and reset sub-view on close.
  const prevOpenRef = useRef(open)
  useEffect(() => {
    if (prevOpenRef.current && !open) {
      flushInline()
      setSubNav({ view: null, dir: 'none', seq: 0 })
      setWrong('')
    }
    prevOpenRef.current = open
  }, [open, flushInline])

  // Flush on unmount (switching to another Bot or leaving chat).
  useEffect(() => () => flushInline(), [flushInline])

  // Flush synchronously before the window closes without blocking window close.
  useEffect(() => {
    const onWindowClose = (): void => flushInline()
    window.addEventListener('beforeunload', onWindowClose)
    window.addEventListener('pagehide', onWindowClose)
    return () => {
      window.removeEventListener('beforeunload', onWindowClose)
      window.removeEventListener('pagehide', onWindowClose)
    }
  }, [flushInline])

  // Escape inside a sub-view returns to the main profile view first before closing the panel.
  useEffect(() => {
    if (!open || !sub) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented && !askingRef.current) {
        event.preventDefault()
        closeSub()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, sub, closeSub])

  const commitName = (): void => {
    nameFocusedRef.current = false
    if (cancellingNameRef.current) {
      cancellingNameRef.current = false
      setNameInput(bot.name)
      return
    }
    const trimmed = nameInput.trim()
    if (!trimmed) {
      setNameInput(bot.name)
      return
    }
    if (trimmed === bot.name) {
      setNameInput(bot.name)
      return
    }
    flushedRef.current.name = trimmed
    setNameInput(trimmed)
    void commit({ name: trimmed }, ['name'], (base) => {
      flushedRef.current.name = null
      setNameInput(base.bot.name)
    })
  }

  const commitPurpose = (): void => {
    purposeFocusedRef.current = false
    if (cancellingPurposeRef.current) {
      cancellingPurposeRef.current = false
      setPurposeInput(savedPurpose)
      return
    }
    if (card === null || card === 'failed') {
      return
    }
    const trimmed = purposeInput.trim()
    if (trimmed === savedPurpose.trim()) {
      setPurposeInput(savedPurpose)
      return
    }
    flushedRef.current.purpose = trimmed
    setPurposeInput(trimmed)
    void commit({ purpose: trimmed }, ['purpose'], (base) => {
      flushedRef.current.purpose = null
      setSavedPurpose(base.purpose)
      setPurposeInput(base.purpose)
    })
  }

  const pickFace = (next: FaceChoice | null): void => {
    setFaceChoice(next)
    if (!next) {
      return
    }
    const picture = next.blob ?? null
    const face = !next.blob && next.pic.kind === 'face' ? next.pic.face : null
    void commit({ picture, face }, ['face'], () => setFaceChoice(null))
  }

  const pickModel = (agent: BotAgent, model: string | undefined): void => {
    const effort = effortAfter(models, modelState, { agent, model })
    setModelState({ agent, model, effort })
    void commit({ agent, model, effort, launchChanged: true }, ['model'], (base) => {
      setModelState({
        agent: base.bot.agent,
        model: base.bot.launch?.model,
        effort: base.bot.launch?.options?.effort
      })
    })
  }

  const pickEffort = (effort: string | undefined): void => {
    const { agent, model } = modelState
    setModelState({ agent, model, effort })
    void commit({ agent, model, effort, launchChanged: true }, ['model'], (base) => {
      setModelState({
        agent: base.bot.agent,
        model: base.bot.launch?.model,
        effort: base.bot.launch?.options?.effort
      })
    })
  }

  const myTimers = timers?.filter(({ botId }) => botId === bot.id)
  const memCount = card && card !== 'failed' ? card.facts.length + card.notes.length : undefined
  const countWords = (n: number | undefined, unit: string): string =>
    n === undefined ? '' : n === 0 ? '暂无' : `${n} ${unit}`

  // Only play panel entrance stagger/swap when showing root view and not returning from a sub-view.
  const rootEnterAttr = subNav.dir === 'back' ? undefined : enterMode !== 'idle' ? enterMode : undefined

  return (
    <div className="lm-panel">
      <div className="lm-panel-bar lm-drag">
        {sub ? (
          <button
            key={`sub-${sub}`}
            type="button"
            className="lm-panel-back lm-feel-back-in"
            onClick={closeSub}
          >
            <LumaIcon name="left" />
            <span>{SUB_TITLE[sub]}</span>
          </button>
        ) : onBackToToday ? (
          <button type="button" className="lm-panel-back" onClick={onBackToToday}>
            <LumaIcon name="left" />
            <span>动态</span>
          </button>
        ) : overlay ? (
          <button type="button" className="lm-panel-back" onClick={onClose}>
            <LumaIcon name="left" />
            <span>返回</span>
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          className="lm-round"
          aria-label="收起资料栏"
          title="收起"
          onClick={onClose}
        >
          <LumaIcon name="chevronsRight" />
        </button>
      </div>

      <div className="lm-panel-scroll">
        {sub === 'memory' ? (
          <div key={`sub-memory-${subNav.seq}`} className="lm-panel-sub" data-sub-dir={subNav.dir}>
            {card && card !== 'failed' ? (
              <BotMemoryContent
                bot={bot}
                card={card}
                onChanged={readCard}
                onAskingChange={(asking) => {
                  askingRef.current = asking
                }}
              />
            ) : (
              <p className="lm-panel-empty">{card === 'failed' ? '加载失败' : '正在加载…'}</p>
            )}
          </div>
        ) : sub === 'skills' ? (
          <div key={`sub-skills-${subNav.seq}`} className="lm-panel-sub" data-sub-dir={subNav.dir}>
            {book && book !== 'failed' ? (
              <BotSkills key={look} bot={bot} book={book} look={look} onAskingChange={setAsking} />
            ) : (
              <p className="lm-panel-empty">{book === 'failed' ? '加载失败' : '正在加载…'}</p>
            )}
          </div>
        ) : sub === 'rules' ? (
          <div key={`sub-rules-${subNav.seq}`} className="lm-panel-sub" data-sub-dir={subNav.dir}>
            {book && book !== 'failed' ? (
              <BotRules bot={bot} book={book} onAskingChange={setAsking} />
            ) : (
              <p className="lm-panel-empty">{book === 'failed' ? '加载失败' : '正在加载…'}</p>
            )}
          </div>
        ) : sub === 'timers' ? (
          <div key={`sub-timers-${subNav.seq}`} className="lm-panel-sub" data-sub-dir={subNav.dir}>
            {myTimers === undefined ? (
              <p className="lm-panel-empty">正在加载…</p>
            ) : myTimers.length === 0 ? (
              <p className="lm-panel-empty">
                {bot.name}暂无定时任务。可在对话中输入「每周五下午 4 点整理本周进展」创建任务。
              </p>
            ) : (
              <div className="lm-bot-card">
                {myTimers.map((timer) => (
                  <button
                    key={timer.id}
                    type="button"
                    className="lm-panel-timer"
                    onClick={() => showLumaPage({ kind: 'timers', bot: bot.id })}
                  >
                    <span>
                      <b>{timer.name}</b>
                      <small>
                        {[
                          timer.when,
                          timer.on ? (timer.next ? `下次 ${timer.next}` : null) : '已停用'
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                    <LumaIcon name="right" />
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div
            key={`root-${enterSeq}-${subNav.seq}`}
            className="lm-panel-root"
            data-enter={rootEnterAttr}
            data-sub-dir={subNav.dir === 'back' ? 'back' : undefined}
          >
            <div className="lm-panel-who">
              <div className="lm-panel-cub-slot">
                <BotFace
                  key={bot.id}
                  own={own}
                  used={used}
                  choice={faceChoice}
                  open={false}
                  size={112}
                  compact
                  savedSeq={savedMarks.face}
                  onChoose={pickFace}
                  onWrong={setWrong}
                />
              </div>
              <div className="lm-panel-field lm-panel-stagger" style={{ '--stagger': 1 } as React.CSSProperties}>
                <input
                  className="lm-panel-name"
                  aria-label="名称"
                  value={nameInput}
                  maxLength={40}
                  autoComplete="off"
                  onFocus={() => {
                    nameFocusedRef.current = true
                    flushedRef.current.name = null
                  }}
                  onChange={(event) => {
                    flushedRef.current.name = null
                    setNameInput(event.target.value)
                  }}
                  onBlur={commitName}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      event.currentTarget.blur()
                    } else if (event.key === 'Escape') {
                      event.preventDefault()
                      cancellingNameRef.current = true
                      nameFocusedRef.current = false
                      latestRef.current.nameInput = bot.name
                      setNameInput(bot.name)
                      event.currentTarget.blur()
                    }
                  }}
                />
                <SavedMark seq={savedMarks.name} className="lm-saved-field" />
              </div>
              <div className="lm-panel-field lm-panel-stagger" style={{ '--stagger': 2 } as React.CSSProperties}>
                {/* One line of it, and the whole of it once clicked to be read or changed. */}
                <textarea
                  className="lm-panel-desc"
                  aria-label="介绍"
                  rows={1}
                  value={purposeOpen ? purposeInput : gistOf(purposeInput)}
                  maxLength={600}
                  autoComplete="off"
                  disabled={card === null || card === 'failed'}
                  placeholder={card === 'failed' ? '加载失败' : card === null ? '正在读取…' : '添加介绍'}
                  onFocus={() => {
                    purposeFocusedRef.current = true
                    flushedRef.current.purpose = null
                    setPurposeOpen(true)
                  }}
                  onChange={(event) => {
                    flushedRef.current.purpose = null
                    setPurposeInput(event.target.value.replace(/\n/g, ' '))
                  }}
                  onBlur={() => {
                    setPurposeOpen(false)
                    commitPurpose()
                  }}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      event.currentTarget.blur()
                    } else if (event.key === 'Escape') {
                      event.preventDefault()
                      cancellingPurposeRef.current = true
                      purposeFocusedRef.current = false
                      latestRef.current.purposeInput = savedPurpose
                      setPurposeInput(savedPurpose)
                      event.currentTarget.blur()
                    }
                  }}
                />
                <SavedMark seq={savedMarks.purpose} className="lm-saved-field" />
              </div>
            </div>

            {wrong ? (
              <p className="lm-wrong lm-panel-wrong" role="alert">
                {wrong}
              </p>
            ) : null}

            <div className="lm-bot-card lm-panel-card lm-panel-stagger" style={{ '--stagger': 3 } as React.CSSProperties}>
              <BotModel
                choices={menu.choices}
                accounts={accounts}
                agent={modelState.agent}
                model={modelState.model}
                effort={modelState.effort}
                savedSeq={savedMarks.model}
                onPick={pickModel}
                onEffort={pickEffort}
              />
            </div>

            <div className="lm-panel-stagger" style={{ '--stagger': 4 } as React.CSSProperties}>
              <PanelPlace bot={bot} />
            </div>

            <div className="lm-bot-card lm-panel-card lm-panel-stagger" style={{ '--stagger': 5 } as React.CSSProperties}>
              <button
                type="button"
                className="lm-bot-line lm-panel-nav-line"
                disabled={card === null || card === 'failed'}
                onClick={() => openSub('memory')}
              >
                <span>记忆</span>
                <em>{card === 'failed' ? '加载失败' : countWords(memCount, '条')}</em>
                <LumaIcon name="right" />
              </button>
              <button
                type="button"
                className="lm-bot-line lm-panel-nav-line"
                onClick={() => {
                  setLook(null)
                  openSub('skills')
                }}
              >
                <span>技能</span>
                <em>{book === 'failed' ? '加载失败' : countWords(book?.skills.filter(({ gone }) => !gone).length, '个')}</em>
                <LumaIcon name="right" />
              </button>
              <button
                type="button"
                className="lm-bot-line lm-panel-nav-line"
                onClick={() => openSub('rules')}
              >
                <span>规则</span>
                <em>{book === 'failed' ? '加载失败' : countWords(book?.rules.length, '条')}</em>
                <LumaIcon name="right" />
              </button>
              <button
                type="button"
                className="lm-bot-line lm-panel-nav-line"
                onClick={() => openSub('timers')}
              >
                <span>定时任务</span>
                <em>{countWords(myTimers?.length, '件')}</em>
                <LumaIcon name="right" />
              </button>
            </div>

            <button
              type="button"
              className="lm-panel-remove lm-panel-stagger"
              style={{ '--stagger': 6 } as React.CSSProperties}
              onClick={() => {
                askingRef.current = true
                void remove(bot).then((gone) => {
                  askingRef.current = false
                  if (gone) {
                    if (onBackToToday) {
                      onBackToToday()
                    } else {
                      onClose()
                    }
                  }
                })
              }}
            >
              删除 Bot
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
