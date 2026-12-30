// 一件费时间的事：一行小卡。谁在做、开了几个、做到百分之几，都不说。
import { useEffect, useRef, useState } from 'react'
import type { LumaJob, LumaQuestion } from '../../../../shared/luma/luma-contract'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { lumaError } from '../bots/bot-actions'
import { lumaJobs } from '../backend/luma-calls'
import { clock } from './failure-words'

const HOLD_MS = 2000
/** Starting again takes the backend a few seconds; past this the card says what it really knows. */
const PRESS_MS = 20_000

/** The words change at most every two seconds, so quick steps don't flicker past. */
export function useHeldWords(words: string, now = false): string {
  const [shown, setShown] = useState(words)
  const since = useRef(0)
  useEffect(() => {
    if (words === shown) {
      return
    }
    const wait = now ? 0 : Math.max(0, since.current + HOLD_MS - Date.now())
    const timer = window.setTimeout(() => {
      since.current = Date.now()
      setShown(words)
    }, wait)
    return () => window.clearTimeout(timer)
  }, [words, shown, now])
  return shown
}

export function LumaJobCard({
  job,
  target,
  onAdd
}: {
  job: LumaJob
  target: RuntimeClientTarget
  onAdd: (job: LumaJob) => void
}): React.JSX.Element {
  const [pressed, setPressed] = useState<'stop' | 'retry' | null>(null)
  // The press shows at once; the backend's own state takes over as soon as it changes.
  useEffect(() => {
    setPressed(null)
  }, [job.state])
  useEffect(() => {
    if (!pressed) {
      return
    }
    const timer = window.setTimeout(() => setPressed(null), PRESS_MS)
    return () => window.clearTimeout(timer)
  }, [pressed])
  const stopping = job.state === 'stopping' || pressed === 'stop'
  const working = job.state === 'working' && !stopping
  const doing = useHeldWords(working ? job.doing : job.title, !working)
  const wants = job.brief ?? ''
  const act = (what: 'stop' | 'retry'): void => {
    setPressed(what)
    lumaJobs[what](target, job.id).catch((error: unknown) => {
      setPressed(null)
      lumaError(error)
    })
  }

  if (job.state === 'needs-you' && job.question && !stopping) {
    return <JobQuestion key={job.question.id} question={job.question} target={target} />
  }
  const again = pressed === 'retry'
  const failed = job.state === 'failed' && !again
  const why = failed ? (job.resetsAt ? `额度已用完，${clock(job.resetsAt)}恢复` : job.reason) : working ? job.reason : null
  return (
    <div className="lm-job" role="status" data-off={working || again ? undefined : ''}>
      <b key={doing}>{failed ? `${job.title}任务失败` : doing}</b>
      <span title={why ?? wants}>{why ?? wants}</span>
      {stopping ? (
        <em>正在停止</em>
      ) : working || job.state === 'needs-you' ? (
        <>
          {job.canAdd ? (
            <button type="button" onClick={() => onAdd(job)}>
              补充
            </button>
          ) : null}
          {job.canStop ? (
            <button type="button" onClick={() => act('stop')}>
              停止
            </button>
          ) : null}
        </>
      ) : again ? (
        <em>立即继续</em>
      ) : (
        <>
          {job.state === 'stopped' ? <em>已停止</em> : null}
          {job.canRetry ? (
            <button type="button" onClick={() => act('retry')}>
              {failed ? '重试' : '继续'}
            </button>
          ) : null}
        </>
      )}
    </div>
  )
}

/** While a job waits on the owner its card is the question; the card comes back once it is answered. */
function JobQuestion({
  question,
  target
}: {
  question: LumaQuestion
  target: RuntimeClientTarget
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const answer = (optionId: string): void => {
    setBusy(true)
    lumaJobs.answer(target, question.sessionId, question.id, optionId).catch((error: unknown) => {
      setBusy(false)
      lumaError(error)
    })
  }
  return (
    <div className="lm-b lm-q" role="group" aria-label="待确认">
      <p>{question.text}</p>
      {question.detail ? (
        <>
          <button
            type="button"
            className="lm-peek"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? '收起' : '查看详情'}
          </button>
          {open ? <div className="lm-ask-detail">{question.detail}</div> : null}
        </>
      ) : null}
      <div className="lm-two">
        {question.options.map((option) => (
          <button
            key={option.id}
            type="button"
            className="lm-big"
            data-yes={option.recommended ? '' : undefined}
            disabled={busy}
            onClick={() => answer(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}
