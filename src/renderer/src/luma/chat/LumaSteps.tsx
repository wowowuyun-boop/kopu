// 做过的步骤：同类合成一行，最多五行；做完只留「用时…」一行小灰字，点一下再看。
import { useMemo, useState } from 'react'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { LumaIcon } from '../icons'
import { MOST_LINES, stepLines, tookWords, type PlanPlace, type StepLine } from './step-words'

/** Nothing here is read out as it changes: the box's own badge says that it works. */
export function LumaSteps({ lines, plan = null }: { lines: readonly StepLine[]; plan?: PlanPlace | null }): React.JSX.Element {
  return (
    <ul className="lm-steps" aria-label="已完成的步骤" aria-live="off">
      {plan ? (
        <li key="plan">
          计划第 <b>{plan.at}</b> 项，共 {plan.total} 项{plan.title ? `：${plan.title}` : ''}
        </li>
      ) : null}
      {lines.map(({ key, before, what, after }) => (
        <li key={key}>
          {before} <b>{what}</b>
          {after ? ` ${after}` : ''}
        </li>
      ))}
    </ul>
  )
}

/** The running turn's, one line fewer when its plan has one. */
export function LumaRunningSteps({ messages, whole, plan }: { messages: readonly NativeChatMessage[]; whole: boolean; plan: PlanPlace | null }): React.JSX.Element {
  const lines = useMemo(() => stepLines(messages, { most: plan ? MOST_LINES - 1 : MOST_LINES, partial: !whole }), [messages, whole, plan])
  return <LumaSteps lines={lines} plan={plan} />
}

export function LumaTook({ seconds, messages, fresh }: { seconds: number; messages: readonly NativeChatMessage[]; fresh: boolean }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const lines = useMemo(() => stepLines(messages), [messages])
  return (
    <div className="lm-took" data-fresh={fresh ? '' : undefined}>
      <button type="button" data-unfold="" disabled={lines.length === 0} aria-expanded={lines.length > 0 ? open : undefined} onClick={() => setOpen(!open)}>
        用时 {tookWords(seconds)}
        {lines.length > 0 ? <LumaIcon name="down" /> : null}
      </button>
      {open ? <LumaSteps lines={lines} /> : null}
    </div>
  )
}
