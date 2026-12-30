// 「正在做」里额度用完、等着接着做的一件：点它去聊天，下面能取消或换模型。
import { useState } from 'react'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import type { LumaLimitWait } from '../../../../shared/luma/views'
import { LUMA_HOME } from '../backend/luma-calls'
import { lumaError } from '../bots/bot-actions'
import { LumaAvatar } from '../bots/LumaAvatar'
import { openLumaPanel } from '../state/panel'
import type { TodayWorkingItem } from './today-data'

export function TodayWaitItem({ item, wait, onOpen }: { item: TodayWorkingItem; wait: LumaLimitWait; onOpen: () => void }): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const callOff = (): void => {
    const { sessionId, turnItemId, resetsAt } = wait
    setBusy(true)
    void callStructuredAgentSession(LUMA_HOME, 'agentSession.cancelUsageLimitContinue', { sessionId, turnItemId, resetsAt })
      .catch(lumaError)
      .finally(() => setBusy(false))
  }
  return (
    <div className="lm-today-row lm-today-wait">
      <button type="button" className="lm-today-wait-open" onClick={onOpen}>
        <LumaAvatar bot={item.bot} size={28} still />
        <span className="lm-today-text">
          <b>{item.title}</b>
          <small>{item.detail}</small>
        </span>
      </button>
      <span className="lm-today-wait-acts">
        <button type="button" disabled={busy} onClick={callOff}>
          取消继续
        </button>
        <button
          type="button"
          onClick={() => {
            onOpen()
            openLumaPanel()
          }}
        >
          切换模型
        </button>
      </span>
    </div>
  )
}
