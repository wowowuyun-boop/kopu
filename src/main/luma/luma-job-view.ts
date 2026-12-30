// A job as its card shows it, read each time from Orca's own records of the worker behind it.
import type { LumaFile, LumaJob, LumaJobState } from '../../shared/luma/luma-contract'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { AgentSessionStatusSummary } from '../../shared/agent-session/agent-session-wire'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { JobRecord } from './luma-jobs'
import { goesOnWords } from '../../shared/luma/clock-words'
import { lumaProxyDown, PROXY_DOWN_TEXT } from './luma-proxy-state'
import { questionOf } from './luma-questions'

const DOING_CHARS = 15
const HOST_STARTED = Date.now()

/** The tool a worker is inside, in the owner's words; null when naming it would only confuse. */
export function toolWords(tool: string | undefined): string | null {
  if (!tool) {
    return null
  }
  if (/web_?(search|fetch)|browser/i.test(tool)) {
    return '搜索资料'
  }
  if (/^(read|glob|grep|search|list|read_image)/i.test(tool)) {
    return '阅读资料'
  }
  return /^(write|edit|apply_patch|str_replace)/i.test(tool) ? '编写内容' : null
}

export function doingText(title: string, tool: string | undefined, note: string | null): string {
  const said = note?.split('\n')[0]?.trim()
  if (said && said.length <= DOING_CHARS && /[\u4e00-\u9fff]/.test(said)) {
    return said
  }
  const words = toolWords(tool)
  const detailed = words ? `${title}：正在${words}` : ''
  const plain = `正在${title}`
  const text = detailed && detailed.length <= DOING_CHARS ? detailed : plain
  return text.length <= DOING_CHARS ? text : `${text.slice(0, DOING_CHARS - 1)}…`
}

export const clock = (at: number, now = Date.now()): string => {
  const date = new Date(at)
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
  return new Date(now).toDateString() === date.toDateString()
    ? time
    : `${date.getMonth() + 1}月${date.getDate()}日 ${time}`
}

const SLOW_MS = 3 * 60_000

/** A working agent nothing has been heard from for minutes: slow, not stopped. */
export function slowText(
  summary: Pick<AgentSessionStatusSummary, 'status' | 'updatedAt'> | null | undefined,
  now = Date.now()
): string | null {
  const quiet = summary?.status === 'working' ? now - summary.updatedAt : 0
  return quiet > SLOW_MS ? `${Math.floor(quiet / 60_000)} 分钟无响应，正在等待` : null
}

/** Why a chat's agent stands still, in one sentence; null while nothing is wrong. */
export function troubleOf(
  summary: AgentSessionStatusSummary | null | undefined
): { text: string; resetsAt: number | null; kind: 'limited' | 'offline' | 'failed' } | null {
  const limit = summary?.usageLimitContinue
  if (limit && summary?.status !== 'working') {
    const back = limit.continueAt ?? limit.resetsAt
    return {
      kind: 'limited',
      text: limit.state === 'scheduled' ? `额度已用完，${goesOnWords({ at: back, guessed: limit.guessed })}` : `额度已用完，${clock(back)} 恢复`,
      resetsAt: back ?? null
    }
  }
  if (!summary || summary.status === 'working' || summary.status === 'attention') {
    return null
  }
  if (summary.turnOutcome !== 'failure' && summary.turnOutcome !== 'interruption') {
    return null
  }
  return lumaProxyDown()
    ? { kind: 'offline', text: PROXY_DOWN_TEXT, resetsAt: null }
    : { kind: 'failed', text: '执行失败，已停止', resetsAt: null }
}

export async function jobView(
  runtime: OrcaRuntimeService,
  job: JobRecord,
  files: LumaFile[]
): Promise<LumaJob> {
  const db = runtime.getOrchestrationDb()
  const dispatchId = job.dispatches.at(-1)
  const dispatch = dispatchId ? db.getDispatchContextById(dispatchId) : undefined
  const worker = dispatchId ? db.getWorkerDispatch(dispatchId) : undefined
  const sessionId = dispatch?.assignee_orca_session_id ?? null
  const host = getStructuredAgentSessionHost()
  const summary = sessionId ? host?.readStatusSummary(sessionId) : null
  const trouble = troubleOf(summary)
  let state: LumaJobState = 'working'
  let reason: string | null = null
  let resetsAt: number | null = null
  const settled = worker?.state
  if (settled === 'succeeded') {
    state = 'done'
  } else if (settled === 'stopped') {
    state = 'stopped'
  } else if (settled === 'failed' || settled === 'abandoned') {
    state = job.stopAt ? 'stopped' : 'failed'
    reason = state === 'failed' ? plainReason(reportedFailure(db, dispatch?.last_failure ?? worker?.last_error)) : null
  } else if (job.stopAt) {
    state = !dispatchId && job.startError ? 'stopped' : 'stopping'
    reason = settled === 'stop_unknown' ? '尚未确认是否已停止' : null
  } else if (job.startError) {
    state = 'failed'
    reason = plainReason(job.startError)
  } else if (summary?.status === 'attention') {
    state = 'needs-you'
  } else if ((!settled || settled === 'ready' || settled === 'starting') && !summary?.hostExecutionOwned && summary?.status !== 'working' && job.changedAt < HOST_STARTED) {
    state = 'failed'
    reason = 'Kopu 已关闭，任务中断'
  } else if (job.stalled && summary?.status !== 'working') {
    state = 'failed'
    reason = trouble?.text ?? job.stalled
    resetsAt = trouble?.resetsAt ?? null
  } else if (trouble) {
    state = 'failed'
    reason = trouble.text
    resetsAt = trouble.resetsAt
  }
  if (state === 'working') {
    reason = slowText(summary)
  }
  const question = state === 'needs-you' && sessionId ? await questionOf(sessionId, job.id) : null
  return {
    id: job.id,
    person: job.person,
    sessionId: job.sessionId,
    botId: job.botId,
    title: job.title,
    brief: job.brief ?? null,
    doing: state === 'working' ? doingText(job.title, summary?.toolName, dispatch?.progress_note ?? null) : job.title,
    state,
    requirements: job.requirements.toReversed().map((item) => ({ ...item, via: item.via ?? 'chat' })),
    reason,
    resetsAt,
    question,
    summary: state === 'done' ? job.summary : null,
    files: state === 'done' ? files.toReversed() : [],
    startedAt: job.startedAt,
    changedAt: job.changedAt,
    canAdd: state !== 'stopping',
    canStop: state === 'working' || state === 'needs-you',
    canRetry: state === 'failed' || state === 'stopped'
  }
}

/** A worker's own words when it reported failure; the record itself only names the report. */
export function reportedFailure(
  db: OrchestrationDb,
  recorded: string | null | undefined
): string | null {
  const id = /"messageId":"([^"]+)"/.exec(recorded ?? '')?.[1]
  return id ? (db.getMessageById(id)?.subject ?? null) : (recorded ?? null)
}

export function plainReason(error: string | null): string {
  if (lumaProxyDown()) {
    return PROXY_DOWN_TEXT
  }
  const first = error?.split('\n')[0]?.trim() ?? ''
  return /[\u4e00-\u9fff]/.test(first) ? first.slice(0, 80) : '任务中断，未完成'
}
