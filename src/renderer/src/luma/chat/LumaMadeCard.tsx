// 全能王的建 Bot 卡：不管是明说要建还是一直要管的事，都先出这一张卡。
// 点「建立」才真建，播小怪物长出来的动画，按钮收起，整张卡点一下进聊天；
// 点「不建」收成一行「没建」；建好后从左栏删除，卡上留「已删除 · 恢复」。
import { useCallback, useEffect, useState } from 'react'
import { refreshBotHost, useBots } from '@/lib/bot-catalog'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { Bot } from '../../../../shared/bot-types'
import { gistOf } from '../../../../shared/luma/bot-duty'
import type { LumaMade } from '../../../../shared/luma/book'
import { useLumaAgentMenu } from '../backend/agent-menu'
import { checkingNewAccount, readyLumaAgent, useLumaAccounts } from '../backend/accounts'
import { usePicksNetwork } from '../state/edition'
import { lumaMade } from '../backend/book-calls'
import { lumaError, openLumaBot } from '../bots/bot-actions'
import { LumaAvatar, LumaPicture } from '../bots/LumaAvatar'
import { calm } from '../state/look'
import { CardButton, Fold } from './cards/CardShell'
import '../bots/book.css'

/** The color has risen by then. */
const GROWN_MS = 1_500

function CreateButton({ busy, accept }: { busy: boolean; accept: (agent?: Bot['agent']) => Promise<void> }): React.JSX.Element {
  const accounts = useLumaAccounts()
  const menu = useLumaAgentMenu(LOCAL_EXECUTION_HOST_ID, true, undefined, true)
  const agent = readyLumaAgent(menu.choices, accounts, menu.defaultAgent)
  const checking = checkingNewAccount(accounts, menu.model.state === 'settled')
  return <CardButton main busy={busy} disabled={busy || checking} onClick={() => void accept(agent)}>创建</CardButton>
}

export function LumaMadeCard({ madeId, text, fresh }: { madeId: string; text: string; fresh: boolean }): React.JSX.Element {
  const [made, setMade] = useState<LumaMade | null>(null)
  const [busy, setBusy] = useState(false)
  const [justCreated, setJustCreated] = useState(false)
  const [grown, setGrown] = useState(!fresh || calm())
  const personal = usePicksNetwork()
  const bots = useBots()
  const bot = bots.find(({ id, hostId }) => id === made?.botId && hostId === LOCAL_EXECUTION_HOST_ID) ?? null
  const read = useCallback(
    () =>
      lumaMade.read(madeId).then(setMade, (error: unknown) => {
        console.error('[luma] a Bot card could not be read', error)
      }),
    [madeId]
  )
  // Renamed or deleted from the sidebar, the card updates with it.
  const seen = bot ? `${bot.id} ${bot.name}` : ''
  useEffect(() => void read(), [read, seen])
  const missing = made?.status === 'created' && made.botId !== null && bot === null
  useEffect(() => {
    if (missing) {
      void refreshBotHost(LOCAL_EXECUTION_HOST_ID)
    }
  }, [missing])

  const drawn = made?.status === 'created' && bot !== null
  useEffect(() => {
    if (drawn && !grown) {
      const timer = window.setTimeout(() => setGrown(true), GROWN_MS)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [drawn, grown])

  if (!made) {
    return <p className="lm-when">{text}</p>
  }

  const during = async (step: () => Promise<void>): Promise<void> => {
    setBusy(true)
    try {
      await step()
    } catch (error) {
      lumaError(error)
    } finally {
      setBusy(false)
    }
  }

  const accept = (agent?: Bot['agent']): Promise<void> =>
    during(async () => {
      if (!calm()) {
        setJustCreated(true)
        setGrown(false)
      }
      const next = await lumaMade.accept(madeId, agent)
      setMade(next)
      await refreshBotHost(LOCAL_EXECUTION_HOST_ID)
    })

  const decline = (): Promise<void> =>
    during(async () => {
      setMade(await lumaMade.decline(madeId))
    })

  const back = (): Promise<void> =>
    during(async () => {
      setMade(await lumaMade.back(madeId))
      await refreshBotHost(LOCAL_EXECUTION_HOST_ID)
    })

  const pending = made.status === 'pending'
  const declined = made.status === 'declined'
  const created = made.status === 'created'
  const alive = created && made.botId !== null
  const deleted = created && made.botId === null
  const openable = alive && bot !== null
  const previewPic = made.face ? ({ kind: 'face', face: made.face } as const) : null

  // The window has yet to hear of a new Bot's face; the one it was shown with is the same.
  const grownPicture = (of: Bot): React.JSX.Element =>
    justCreated && previewPic ? <LumaPicture pic={previewPic} size={72} still /> : <LumaAvatar bot={of} size={72} still />

  const openCard = (): void => {
    if (openable && !busy) {
      openLumaBot(bot)
    }
  }

  return (
    <div className="lm-card-place lm-made">
      <div
        className="lm-card"
        data-openable={openable ? '' : undefined}
        role="group"
        aria-label={pending ? `待创建 Bot：${made.name}` : `新建 Bot：${made.name}`}
      >
        <Fold on={pending || alive}>
          <div
            className="lm-card-in lm-made-body"
            role={openable ? 'button' : undefined}
            tabIndex={openable ? 0 : undefined}
            aria-label={openable ? `进入「${made.name}」的对话` : undefined}
            onClick={openCard}
            onKeyDown={(event) => {
              if (openable && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault()
                openCard()
              }
            }}
          >
            <div
              className="lm-born"
              data-pending={pending ? '' : undefined}
              data-grown={grown && !pending ? '' : undefined}
              data-drawn={drawn ? '' : undefined}
              data-anim={justCreated ? '' : undefined}
            >
              <span className="lm-ghost" aria-hidden>
                {pending ? (
                  previewPic ? (
                    <span className="lm-preview">
                      <LumaPicture pic={previewPic} size={72} still />
                    </span>
                  ) : null
                ) : bot ? (
                  <>
                    <span className="lm-shade">{grownPicture(bot)}</span>
                    <span className="lm-fill">{grownPicture(bot)}</span>
                  </>
                ) : previewPic ? (
                  <span className="lm-shade">
                    <LumaPicture pic={previewPic} size={72} still />
                  </span>
                ) : null}
              </span>
              <span>
                <b>{made.name}</b>
                <small>{gistOf(made.job)}</small>
                {pending && /[。；;\n]\s*\S/.test(made.job) ? (
                  <details>
                    <summary>查看完整职责</summary>
                    <small>{made.job}</small>
                  </details>
                ) : null}
              </span>
            </div>

            <Fold on={pending}>
              <div className="lm-card-btns">
                {pending && personal ? <CreateButton busy={busy} accept={accept} /> : (
                  <CardButton main busy={busy} disabled={busy} onClick={() => void accept()}>创建</CardButton>
                )}
                <CardButton disabled={busy} onClick={() => void decline()}>
                  取消
                </CardButton>
              </div>
            </Fold>
          </div>
        </Fold>

        <Fold on={declined}>
          {declined ? (
            <div className="lm-card-line" role="status">
              <span>已取消</span>
            </div>
          ) : null}
        </Fold>

        <Fold on={deleted}>
          {deleted ? (
            <div className="lm-card-line" role="status">
              <span>已删除「{made.name}」</span>
              {made.kept ? (
                <>
                  <span className="lm-card-dot" aria-hidden>
                    ·
                  </span>
                  <button type="button" disabled={busy} onClick={() => void back()}>
                    恢复
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
        </Fold>
      </div>
    </div>
  )
}
