// A chat's background as one sentence, made from what Orca already knows; no model is asked.
import type { AgentSessionUsageLimitContinue } from '../../shared/agent-session/lifecycle/stopping/agent-session-usage-limit-continue-wire'
import type { LumaJob, LumaStatus } from '../../shared/luma/luma-contract'
import type { LumaLimit } from '../../shared/luma/views'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { jobsOfChat } from './luma-jobs'
import { slowText, toolWords, troubleOf } from './luma-job-view'
import { lumaProxyDown, PROXY_DOWN_TEXT } from './luma-proxy-state'
import { questionOf } from './luma-questions'

const RECENT_MS = 10 * 60_000

const limitView = (limit: AgentSessionUsageLimitContinue | undefined): LumaLimit | null =>
  limit
    ? {
        turnItemId: limit.turnItemId,
        resetsAt: limit.resetsAt,
        at: limit.continueAt ?? limit.resetsAt,
        guessed: limit.guessed === true,
        state: limit.state,
        soon: limit.soon === true
      }
    : null

export async function chatStatus(
  runtime: OrcaRuntimeService,
  sessionId: string,
  jobs?: LumaJob[]
): Promise<LumaStatus> {
  const mine = jobs ?? (await jobsOfChat(runtime, sessionId))
  const summary = getStructuredAgentSessionHost()?.readStatusSummary(sessionId)
  const trouble = troubleOf(summary)
  // An error from long ago is history, not this chat's state; a used-up limit lasts until it resets.
  const old = Date.now() - (summary?.statusStartedAt ?? summary?.updatedAt ?? 0) > RECENT_MS
  const own = summary?.status === 'attention' ? await questionOf(sessionId, null) : null
  return describe(sessionId, mine, {
    question: own,
    asking: summary?.status === 'attention',
    working: summary?.status === 'working',
    stopping: summary?.stopping === true,
    tool: summary?.toolName,
    trouble: trouble && trouble.kind !== 'limited' && old ? null : trouble,
    offline: lumaProxyDown(),
    slow: slowText(summary),
    limit: summary?.status === 'working' ? null : limitView(summary?.usageLimitContinue)
  })
}

export function describe(
  sessionId: string,
  jobs: readonly LumaJob[],
  own: {
    question: LumaStatus['question']
    asking: boolean
    working: boolean
    stopping: boolean
    tool: string | undefined
    trouble: ReturnType<typeof troubleOf>
    offline: boolean
    slow?: string | null
    limit?: LumaLimit | null
  },
  now = Date.now()
): LumaStatus {
  const by = (state: LumaJob['state']): LumaJob[] => jobs.filter((job) => job.state === state)
  const say = (
    state: LumaStatus['state'],
    text: string,
    more: Partial<LumaStatus> = {}
  ): LumaStatus => ({
    sessionId,
    state,
    text,
    resetsAt: null,
    limit: own.limit ?? null,
    question: null,
    jobIds: jobs.filter((job) => job.state !== 'done' && job.state !== 'stopped').map((job) => job.id),
    ...more
  })
  const asked = by('needs-you')[0]
  if (own.asking || asked) {
    const question = own.question ?? asked?.question ?? null
    return say('needs-you', question?.text ?? '有操作待确认', { question })
  }
  const stopping = by('stopping')
  if (own.stopping || stopping.length > 0) {
    return say('stopping', stopping.length === 1 ? `正在停止「${stopping[0]?.title}」` : '正在停止')
  }
  const working = by('working')
  // Nothing sent now would be answered, so it is said before the owner writes, not after.
  if (own.offline) {
    return say('offline', PROXY_DOWN_TEXT)
  }
  if (working.length > 0) {
    return say(
      'working',
      working.length === 1 ? (working[0]?.doing ?? '') : `正在处理 ${working.length} 项任务：${working.map((job) => job.title).join('、')}`
    )
  }
  if (own.working) {
    const words = toolWords(own.tool)
    return say('thinking', own.slow ?? (words ? `正在${words}` : '正在思考'))
  }
  if (own.trouble) {
    return say(own.trouble.kind, own.trouble.text, { resetsAt: own.trouble.resetsAt })
  }
  // Only while it is the latest news: a later job that ended well replaces it.
  const latest = jobs.toSorted((a, b) => a.changedAt - b.changedAt).at(-1)
  const failed = latest?.state === 'failed' && now - latest.changedAt < RECENT_MS ? latest : null
  return failed
    ? say(failed.resetsAt ? 'limited' : 'failed', `「${failed.title}」执行失败：${failed.reason ?? '执行中断'}`, { resetsAt: failed.resetsAt })
    : say('idle', '')
}
