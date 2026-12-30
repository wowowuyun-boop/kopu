// Bot 要用一个还没连接的应用时出的卡：点一次「连接」走完登录，所有 Bot 就都能用。
// 登录与连接页用同一套；答过的卡收成一行，重开对话也一样，不会再次生效。
import { useEffect, useRef, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { LumaConnectCard as Card } from '../../../../shared/luma/connect-card'
import { LUMA_HOME } from '../backend/luma-calls'
import { lumaError } from '../bots/bot-actions'
import { nameAtEnd, purposeOf } from '../pages/connection-entries'
import { ConnectorIcon } from '../pages/ConnectorIcon'
import { DeviceCodeModal } from '../pages/DeviceCodeModal'
import { useConnections } from '../pages/use-connections'
import { CardButton, CardShell } from './cards/CardShell'
import '../bots/book.css'

const LINES = {
  done: (name: string): string => `已连接${nameAtEnd(name)}`,
  declined: (name: string): string => `暂不连接${nameAtEnd(name)}`,
  replaced: (name: string): string => `${name}：请使用较新的连接卡片`
}

export function LumaConnectCard({ cardId, text }: { cardId: string; text: string }): React.JSX.Element {
  const [card, setCard] = useState<Card | null>(null)
  useEffect(() => {
    let gone = false
    const read = (): void =>
      void callRuntimeRpc<Card>(LUMA_HOME, 'luma.connect.card', { id: cardId }).then(
        (next) => !gone && setCard(next),
        (error: unknown) => console.error('[luma] a connect card could not be read', error)
      )
    read()
    // A newer card may have taken its place, here or in another window.
    window.addEventListener(CARDS_CHANGED, read)
    return () => {
      gone = true
      window.removeEventListener(CARDS_CHANGED, read)
    }
  }, [cardId])
  useEffect(() => {
    // Shown for the first time: older ones for the same app look again.
    window.dispatchEvent(new Event(CARDS_CHANGED))
  }, [])
  if (!card) {
    return <p className="lm-when">{text}</p>
  }
  const answer = async (said: 'done' | 'declined', pressed = false): Promise<void> => {
    try {
      setCard(await callRuntimeRpc<Card>(LUMA_HOME, 'luma.connect.answer', { id: cardId, answer: said, ...(pressed ? { pressed } : {}) }))
    } catch (error) {
      lumaError(error)
    }
  }
  const { status, name, app } = card
  return (
    <div className="lm-card-place lm-made">
      <CardShell
        label={`连接${nameAtEnd(name)}`}
        line={status === 'open' ? null : LINES[status](name)}
        good={status === 'done'}
      >
        <div className="lm-connect-app">
          <span className="lm-link-logo">
            <ConnectorIcon brand={app as Parameters<typeof ConnectorIcon>[0]['brand']} />
          </span>
          <span className="lm-link-words">
            <b>{name}</b>
            <small>{purposeOf(app)}</small>
          </span>
        </div>
        {status === 'open' ? <Ask card={card} onAnswer={answer} /> : null}
      </CardShell>
    </div>
  )
}

const CARDS_CHANGED = 'luma:connect-cards-changed'

function Ask({ card, onAnswer }: { card: Card; onAnswer: (said: 'done' | 'declined', pressed?: boolean) => Promise<void> }): React.JSX.Element {
  const connections = useConnections(true)
  const entry = connections.list.find(({ key }) => key === card.app)
  const on = entry?.state === 'on'
  /** Pressed here and not given up since: only then does the Bot go on by itself. */
  const pressed = useRef(false)
  const failed = entry?.state === 'failed'
  useEffect(() => {
    if (failed) {
      pressed.current = false
    }
  }, [failed])
  const answered = useRef(false)
  useEffect(() => {
    if (on && !answered.current) {
      answered.current = true
      void onAnswer('done', pressed.current)
    }
  })

  const busy = entry?.state === 'waiting' || entry?.state === 'starting'
  const waiting = entry?.state === 'waiting'
  const knows = connections.loaded && entry !== undefined && entry.unsure !== 'asking'
  const press = (): void => {
    if (!entry) {
      return
    }
    pressed.current = true
    connections.connect(entry)
  }
  const stop = (): void => {
    pressed.current = false
    connections.cancel()
  }
  return (
    <>
      {entry?.state === 'failed' ? (
        <p className="lm-wrong" role="alert">
          连接失败。{entry.error}
        </p>
      ) : waiting ? (
        <p className="lm-connect-wait" role="status">
          请在浏览器中完成授权，完成后将自动连接。
        </p>
      ) : null}
      <div className="lm-card-btns">
        {waiting ? (
          <>
            {connections.canReopen ? <CardButton onClick={connections.reopen}>重新打开浏览器</CardButton> : null}
            <CardButton onClick={stop}>取消</CardButton>
          </>
        ) : (
          <>
            <CardButton
              main
              busy={busy}
              disabled={!knows || on || busy}
              onClick={press}
            >
              {entry?.state === 'failed' ? '重试' : entry?.state === 'expired' ? '重新登录' : '连接'}
            </CardButton>
            <CardButton disabled={busy || on} onClick={() => void onAnswer('declined')}>
              暂不
            </CardButton>
          </>
        )}
      </div>
      {connections.code ? (
        <DeviceCodeModal code={connections.code} onOpen={connections.reopen} onClose={stop} />
      ) : null}
    </>
  )
}
