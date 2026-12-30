// 额度用完那张卡：几点接着做、不用接着做、换个模型。只有聊天里最后那张是活的，以前的收成一行。
import { createContext, useContext, useState } from 'react'
import { clock, goesOnWords, hour } from '../../../../shared/luma/clock-words'
import type { LumaLimit } from '../../../../shared/luma/views'
import { CardButton, CardLine, CardShell } from './cards/CardShell'

export type LumaLimitDesk = {
  /** The row that speaks of the stop the chat stands at now. */
  live: string | null
  /** What becomes of it, as the host sees it; null: nothing goes on by itself. */
  limit: LumaLimit | null
  /** The account's own time, when it named one. */
  callOff: (limit: LumaLimit) => Promise<void>
  takeUp: (limit: LumaLimit) => Promise<void>
  /** The owner says so themselves, whatever the clock says. */
  goOn: () => Promise<boolean>
  changeModel: () => void
}
export const LumaLimitContext = createContext<LumaLimitDesk | null>(null)

/** What the card says under 「额度用完了」. */
export function limitWords(limit: LumaLimit | null, resetsAt: number | undefined, now = Date.now()): string {
  if (limit?.state === 'scheduled') {
    return `${goesOnWords(limit, now)}。`
  }
  if (limit?.soon) {
    return '额度恢复后再次用完，已停止自动继续。'
  }
  if (limit?.state === 'cancelled') {
    return '已取消自动继续，可手动继续。'
  }
  if (limit?.state === 'failed') {
    return '多次重试后额度仍未恢复，任务已暂停。'
  }
  return resetsAt !== undefined && resetsAt > now ? `${hour(resetsAt, now)} 恢复，届时可手动继续。` : '任务已暂停，额度恢复后可手动继续。'
}

export function LumaLimitCard({ rowKey, resetsAt }: { rowKey: string; resetsAt: number | undefined }): React.JSX.Element {
  const desk = useContext(LumaLimitContext)
  const [busy, setBusy] = useState(false)
  if (desk?.live !== rowKey) {
    return (
      <div className="lm-card" data-folded="" role="group" aria-label="额度已用完">
        <CardLine line="额度已用完，任务暂停" good={false} />
      </div>
    )
  }
  const { limit } = desk
  const waits = limit?.state === 'scheduled'
  const act = (work: () => Promise<unknown>): void => {
    setBusy(true)
    void work().finally(() => setBusy(false))
  }
  const canTakeUp = limit !== null && limit.state === 'cancelled' && !limit.soon && (limit.guessed || limit.at > Date.now())
  return (
    <CardShell label="额度已用完" line={null}>
      <div className="lm-card-head">
        <b title={limit && !limit.guessed ? clock(limit.at) : undefined}>额度已用完</b>
      </div>
      <p>{limitWords(limit, resetsAt)}</p>
      <div className="lm-card-btns">
        {waits ? (
          <CardButton busy={busy} onClick={() => act(() => desk.callOff(limit))}>
            取消自动继续
          </CardButton>
        ) : canTakeUp ? (
          <CardButton main busy={busy} onClick={() => act(() => desk.takeUp(limit))}>
            恢复后继续
          </CardButton>
        ) : (
          <CardButton main busy={busy} onClick={() => act(desk.goOn)}>
            继续
          </CardButton>
        )}
        <CardButton disabled={busy} onClick={desk.changeModel}>
          切换模型
        </CardButton>
      </div>
    </CardShell>
  )
}
