// 新建 Bot 居中浮层（约 440 宽）：保留草稿、焦点锁在卡片内、模型菜单走 Portal 不被裁切、带进场与退场动画。
import { useEffect, useId, useRef, useState } from 'react'
import { useLumaAgentMenu } from '../backend/agent-menu'
import { useBots } from '@/lib/bot-catalog'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { AgentChatPermissionMode } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { agentChatPermissionModes } from '../../../../shared/agent-launch/permissions/agent-chat-permission-support'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { LumaFace } from '../../../../shared/luma/faces'
import { checkingNewAccount, readyLumaAgent, useLumaAccounts } from '../backend/accounts'
import { useLumaFaces } from '../backend/luma-calls'
import { changeGroups } from '../state/groups'
import { useUsualModels } from '../state/usual-model'
import { closeNewBotModal, type NewBotRequest } from '../state/view'
import { createLumaBot, lumaErrorWords, openLumaBot } from './bot-actions'
import { keepDraft, keptDraft, type BotDraft } from './bot-draft'
import { BotFace, firstFree } from './BotFace'
import { BotModel } from './BotModel'
import { MODE_WORDS } from './mode-words'

const NEW_DRAFT_KEY = 'new'
const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

const modeOf = (mode: string | undefined): keyof typeof MODE_WORDS =>
  mode === 'full-access' ? 'full-access' : 'ask'

function useUsualMode(): AgentChatPermissionMode {
  const settings = useAppStoreKey('settings')
  return modeOf(settings?.agentPermissionDefault ?? settings?.nativeChatPermissionMode)
}

const pictureOf = ({ face }: BotDraft): { picture: Blob | null; face: LumaFace | null } => ({
  picture: face?.blob ?? null,
  face: face && !face.blob && face.pic.kind === 'face' ? face.pic.face : null
})

export function LumaNewBotModal({
  request,
  closing = false
}: {
  request: NewBotRequest
  closing?: boolean
}): React.JSX.Element {
  const faces = useLumaFaces()
  const bots = useBots().filter((bot) => bot.hostId === LOCAL_EXECUTION_HOST_ID)
  const faceMap = faces.value?.faces ?? {}
  // Count only living local Bots so deleted Bots never block an unused monster from being picked first.
  const used: readonly LumaFace[] = bots
    .map((bot) => faceMap[bot.id])
    .filter((face): face is LumaFace => face !== undefined)
  return (
    <NewBotModalBody
      used={used}
      ready={faces.state !== 'loading'}
      startName={request.name}
      group={request.group}
      returnFocusTo={request.returnFocusTo}
      closing={closing}
    />
  )
}

function NewBotModalBody({
  used,
  ready,
  startName,
  group,
  returnFocusTo,
  closing
}: {
  used: readonly LumaFace[]
  ready: boolean
  startName: string | undefined
  group: string | undefined
  returnFocusTo: HTMLElement | null | undefined
  closing: boolean
}): React.JSX.Element {
  const [draft, setDraft] = useState<BotDraft>(() => {
    const kept = startName ? undefined : keptDraft(NEW_DRAFT_KEY)
    return (
      kept ?? {
        name: startName ?? '',
        purpose: '',
        face: null,
        agent: undefined,
        model: undefined,
        effort: undefined,
        mode: undefined
      }
    )
  })
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState('')
  const [permAboutSeq, setPermAboutSeq] = useState(0)
  const menu = useLumaAgentMenu(LOCAL_EXECUTION_HOST_ID, true, undefined, true)
  const accounts = useLumaAccounts()
  const usual = useUsualMode()
  const usualModels = useUsualModels()
  const permId = useId()
  const titleId = useId()
  const modalRef = useRef<HTMLDivElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const createdRef = useRef(false)
  const focusReturnedRef = useRef(false)

  const agent = draft.agent ?? readyLumaAgent(menu.choices, accounts, menu.defaultAgent)
  const checking = !draft.agent && checkingNewAccount(accounts, menu.model.state === 'settled')
  const model = draft.agent ? draft.model : agent && usualModels[agent]
  const change = (next: Partial<BotDraft>): void => setDraft((now) => ({ ...now, ...next }))

  // Persist non-empty draft so Esc, backdrop click, or 取消 preserves typed text for next open.
  const started = draft.name.trim() !== '' || draft.purpose.trim() !== ''
  useEffect(() => {
    if (!createdRef.current) {
      keepDraft(NEW_DRAFT_KEY, started ? draft : null)
    }
  }, [draft, started])

  const restoreFocus = (): void => {
    if (createdRef.current || focusReturnedRef.current) {
      return
    }
    focusReturnedRef.current = true
    const target =
      returnFocusTo && returnFocusTo.isConnected
        ? returnFocusTo
        : document.querySelector<HTMLElement>('.lm-side-top [aria-label="新建"]')
    target?.focus()
  }

  // Focus the name input on open, and return focus to trigger when closed without creating.
  useEffect(() => {
    nameRef.current?.focus()
    return () => {
      restoreFocus()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnFocusTo])

  useEffect(() => {
    if (closing) {
      restoreFocus()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing])

  // Trap Tab focus inside the modal card (skipping while a Radix portal menu holds focus).
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (closing) {
      return
    }
    if (event.key === 'Escape' && !event.nativeEvent.isComposing && !event.defaultPrevented) {
      event.preventDefault()
      closeNewBotModal()
      return
    }
    if (event.key !== 'Tab') {
      return
    }
    const dialog = modalRef.current
    if (!dialog) return
    const active = document.activeElement as HTMLElement | null
    if (active && active.closest('[role="menu"], [data-slot="popover-content"]')) {
      return
    }
    const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.offsetParent !== null
    )
    if (items.length === 0) return
    const first = items[0]!
    const last = items[items.length - 1]!
    if (event.shiftKey) {
      if (!active || !dialog.contains(active) || active === first) {
        event.preventDefault()
        last.focus()
      }
    } else if (!active || !dialog.contains(active) || active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const make = async (): Promise<void> => {
    if (!draft.name.trim() || busy || checking || closing) {
      return
    }
    setBusy(true)
    setWrong('')
    try {
      const bot = await createLumaBot({
        name: draft.name,
        purpose: draft.purpose,
        ...pictureOf({ ...draft, face: draft.face ?? firstFree(used) }),
        ...(agent ? { agent } : {}),
        ...(draft.mode ? { permissionMode: draft.mode } : {}),
        ...(model ? { launch: { model } } : {})
      })
      createdRef.current = true
      keepDraft(NEW_DRAFT_KEY, null)
      if (group) {
        await changeGroups({ do: 'place', bot: bot.id, group })
      }
      closeNewBotModal()
      openLumaBot(bot)
    } catch (error) {
      setWrong(lumaErrorWords(error))
      setBusy(false)
    }
  }

  const modes = agent ? agentChatPermissionModes(agent)?.modes : undefined
  const nowMode = modeOf(draft.mode ?? usual)
  const modalState = closing ? 'closing' : 'open'

  return (
    <>
      <button
        type="button"
        className="lm-veil"
        data-state={modalState}
        aria-label="关闭新建 Bot"
        tabIndex={-1}
        onClick={() => !closing && closeNewBotModal()}
      />
      <div className="lm-modal-wrap">
        <div
          ref={modalRef}
          className="lm-modal"
          data-state={modalState}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          inert={closing || undefined}
          onKeyDown={onKeyDown}
        >
          <h2 id={titleId} className="lm-modal-title">
            新建 Bot
          </h2>
          <form
            className="lm-modal-form"
            onSubmit={(event) => {
              event.preventDefault()
              void make()
            }}
          >
            <div className="lm-modal-face">
              {ready ? (
                <BotFace
                  own={null}
                  used={used}
                  choice={draft.face}
                  open
                  size={88}
                  compact
                  onChoose={(face) => change({ face })}
                  onWrong={setWrong}
                />
              ) : null}
            </div>

            <div className="lm-bot-card">
              <label className="lm-bot-line">
                <span>名称</span>
                <input
                  ref={nameRef}
                  value={draft.name}
                  maxLength={40}
                  autoComplete="off"
                  placeholder="例如：客户跟进"
                  onChange={(event) => change({ name: event.target.value })}
                />
              </label>
              <label className="lm-bot-line">
                <span>职责</span>
                <textarea
                  rows={1}
                  value={draft.purpose}
                  maxLength={600}
                  placeholder="简述职责，留空则不限任务类型"
                  onChange={(event) => change({ purpose: event.target.value.replace(/\n/g, ' ') })}
                />
              </label>
            </div>

            <div className="lm-bot-card" data-apart="">
              <BotModel
                choices={menu.choices}
                accounts={accounts}
                agent={agent}
                model={model}
                onPick={(next, picked) => change({ agent: next, model: picked })}
              />
            </div>

            {modes ? (
              <div className="lm-modal-perm">
                <h3 id={permId}>权限</h3>
                <div
                  className="lm-bot-modes lm-panel-modes"
                  role="radiogroup"
                  aria-labelledby={permId}
                  data-active={nowMode === 'full-access' ? '1' : '0'}
                >
                  <span className="lm-mode-thumb" aria-hidden />
                  {(['ask', 'full-access'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={mode === nowMode}
                      onClick={() => {
                        if (mode !== nowMode || draft.mode === undefined) {
                          change({ mode })
                          setPermAboutSeq((n) => n + 1)
                        }
                      }}
                    >
                      {MODE_WORDS[mode][0]}
                    </button>
                  ))}
                </div>
                <p
                  key={permAboutSeq}
                  className={`lm-bot-about${permAboutSeq > 0 ? ' lm-feel-about' : ''}`}
                >
                  {MODE_WORDS[nowMode][1]}
                </p>
              </div>
            ) : null}

            {wrong ? (
              <p className="lm-wrong" role="alert">
                {wrong}
              </p>
            ) : null}

            <div className="lm-modal-foot">
              <button type="button" className="lm-big" data-plain="" onClick={closeNewBotModal}>
                取消
              </button>
              <button type="submit" className="lm-big" data-yes="" disabled={!draft.name.trim() || busy || checking}>
                {busy ? '正在准备' : '开始对话'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  )
}
