// What happens to a job's worker is shown on the job itself, so its Bot isn't woken to repeat it. A worker
// that ends its turn without handing anything over is asked to go on once before the job counts as failed.
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { callAsChat } from './luma-session-call'

type Watched = { jobId: string; sessionId: string; back: boolean; nudged: boolean }

const watched = new Map<string, Watched>()
let host: OrcaRuntimeService | null = null
let onStalled: (jobId: string, reason: string) => void = () => {}

export function startJobWatch(
  runtime: OrcaRuntimeService,
  stalled: (jobId: string, reason: string) => void
): void {
  host = runtime
  onStalled = stalled
}

export function watchDispatch(dispatchId: string, job: Omit<Watched, 'nudged'>): void {
  watched.set(dispatchId, { ...job, nudged: watched.get(dispatchId)?.nudged ?? false })
}

const STALLED: Record<string, string> = {
  finished: '已停止，未提交结果',
  errored: '执行失败，已停止',
  exited: '意外退出',
  lost: '连接中断',
  'start-failed': '启动失败',
  'start-blocked': '启动失败',
  'never-ready': '启动失败',
  'start-unconfirmed': '无法确认启动状态'
}

/** Whether Luma deals with a worker's trouble itself; false lets Orca wake the Bot. */
export function lumaTakesTrouble(dispatchId: string, payload: Record<string, unknown>): boolean {
  const job = watched.get(dispatchId)
  if (!job) {
    return false
  }
  // The owner answers on the job's card, which also says when the model is slow.
  if (payload.approval || payload.modelWait || payload.stopReason === 'needs-input') {
    return true
  }
  if (payload.stopReason === 'finished' && !job.nudged && host) {
    job.nudged = true
    void callAsChat(host, job.sessionId, 'orchestration.send', {
      to: `dispatch:${dispatchId}`,
      type: 'handoff',
      subject: '还没有交付',
      body: '你停下来了，但结果还没有交给主人。接着做完，用 orca luma deliver 交付；做不成就用 worker_done --outcome failed 说清原因。'
    }).catch((error: unknown) => {
      console.warn('[luma] a stopped worker was not asked to go on', job.jobId, error)
      onStalled(job.jobId, STALLED.finished ?? '')
    })
    return true
  }
  const reason = STALLED[String(payload.stopReason ?? 'errored')]
  if (reason) {
    onStalled(job.jobId, reason)
  }
  return !job.back
}

/** Whether a worker's own report of failure stays on the job's card. */
export const lumaTakesFailure = (dispatchId: string | undefined): boolean =>
  dispatchId !== undefined && watched.get(dispatchId)?.back === false
