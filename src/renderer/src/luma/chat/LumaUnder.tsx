// 一句话底下能按的：再试一次、接着说、撤回、复制。
import { useContext, useEffect, useRef, useState } from 'react'
import { lumaServices } from '../backend/luma-calls'
import { showLumaPage } from '../state/view'
import { LumaIcon } from '../icons'
import { copyWords } from '../open/open-actions'
import type { LumaAgain, LumaRow } from './chat-rows'
import { noKeyWords } from './failure-words'
import { LumaCardsContext } from './cards/cards-context'
import { CardButton, CardShell } from './cards/CardShell'
import { wholeWords } from './whole-words'

/** Under words it has not taken up yet. */
export function Waiting({
  held,
  paused,
  onTakeBack,
  onSend
}: {
  held: boolean
  /** It stands still until the owner sends it on. */
  paused: boolean
  onTakeBack: () => Promise<void>
  onSend: () => Promise<void>
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const press = (step: () => Promise<void>): void => {
    setBusy(true)
    void step().finally(() => setBusy(false))
  }
  return (
    <div className="lm-under" role="status">
      {held ? '发送失败' : paused ? '已暂停发送' : '当前步骤完成后处理'}
      {paused ? (
        <button type="button" disabled={busy} onClick={() => press(onSend)}>
          继续发送
        </button>
      ) : null}
      <button type="button" disabled={busy} onClick={() => press(onTakeBack)}>
        撤回
      </button>
    </div>
  )
}

/** It could not be done: the one red card there is, and only the software's. */
function Failed({
  row,
  onAgain
}: {
  row: Extract<LumaRow, { kind: 'trouble' }>
  onAgain: ((again: LumaAgain) => Promise<boolean>) | undefined
}): React.JSX.Element {
  const chat = useContext(LumaCardsContext)
  const [busy, setBusy] = useState(false)
  const id = `trouble:${row.key}`
  const mark = chat?.marks?.cards[id]
  const { again } = row
  const { keyless } = row
  const [text, setText] = useState(row.text)
  useEffect(() => {
    if (keyless) {
      void lumaServices.list().then(
        (all) => setText(noKeyWords(keyless, all.find(({ id: one }) => one === keyless)?.name)),
        () => {}
      )
    }
  }, [keyless])
  const why = again && onAgain ? text.replace(/，(?:再试一次|请重试)/, '') : text
  const said = why.replace(/^(?:刚才没做成|任务失败)，?/, '').replace(/^。$/, '')
  const press = async (words: string, send: () => Promise<boolean>): Promise<void> => {
    setBusy(true)
    await chat?.pick(id, mark?.rev ?? 0, { said: words, words, ids: [], at: Date.now(), late: false }, send)
    setBusy(false)
  }
  const live = mark?.picked ? mark.picked.said : null
  return (
    <CardShell tone="bad" label="任务失败" line={live ?? (onAgain || !again ? null : `任务失败${said ? `：${said}` : ''}`)} good={false}>
      <div className="lm-card-head">
        <b>任务失败</b>
      </div>
      {said ? <p>{said}</p> : null}
      {text.includes('「连接」') ? (
        <div className="lm-card-btns">
          <CardButton main onClick={() => showLumaPage({ kind: 'links', tab: 'accounts' })}>
            打开连接
          </CardButton>
        </div>
      ) : null}
      {again && onAgain ? (
        <div className="lm-card-btns">
          <CardButton main busy={busy} disabled={!chat?.marks} onClick={() => void press(TRIED, () => onAgain(again))}>
            {again.label}
          </CardButton>
          {busy ? null : (
            <CardButton disabled={!chat?.marks} onClick={() => void press('任务失败，已取消重试', () => Promise.resolve(true))}>
              暂不处理
            </CardButton>
          )}
        </div>
      ) : null}
    </CardShell>
  )
}
const TRIED = '任务失败，已重试'

/** It failed, or stopped halfway: why, and the one thing to press. */
export function Trouble({
  row,
  onAgain
}: {
  row: Extract<LumaRow, { kind: 'trouble' }>
  onAgain: ((again: LumaAgain) => Promise<boolean>) | undefined
}): React.JSX.Element {
  const [sent, setSent] = useState(false)
  const out = useRef(false)
  const { again } = row
  if (row.how === 'failed') {
    return <Failed row={row} onAgain={onAgain} />
  }
  const press = async (): Promise<void> => {
    if (again && onAgain && !out.current) {
      out.current = true
      setSent(true)
      // It goes out once; a refusal gives the button back.
      if (!(await onAgain(again).catch(() => false))) {
        out.current = false
        setSent(false)
      }
    }
  }
  return (
    <div className="lm-trouble" data-how={row.how} role="status">
      <span>{again && onAgain ? row.text.replace(/，(?:再试一次|请重试)/, '') : row.text}</span>
      {again && onAgain ? (
        <button type="button" disabled={sent} onClick={() => void press()}>
          {again.label}
        </button>
      ) : null}
    </div>
  )
}

/** Copies the whole of one bubble; there when the pointer or the keyboard is on it. */
export function CopyButton(): React.JSX.Element {
  return (
    <button
      type="button"
      className="lm-b-copy"
      onClick={(event) => {
        const bubble = event.currentTarget.closest('.lm-b')
        if (bubble) {
          copyWords(wholeWords(bubble))
        }
      }}
    >
      <LumaIcon name="copy" />
      复制
    </button>
  )
}
