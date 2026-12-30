// One thing a Bot does for the owner, whoever works on it behind the chat: its requirements, state and files.
// The work itself is an ordinary Orca worker; this keeps the owner's view of it.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import {
  LUMA_OWNER,
  type LumaFile,
  type LumaJob,
  type LumaRequirement
} from '../../shared/luma/luma-contract'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { botOfSession } from '../bots/bot-session-tabs'
import { writeInChat } from '../bots/bot-chat-status-line'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { parseDshModelTuple } from '../../shared/agent-session/options/model-catalog/dsh-model-id'
import { stopWorkerAndHelpers } from '../runtime/rpc/methods/orchestration/worker/worker-stop'
import { WORKER_SETTLED_STATE_SET } from '../runtime/orchestration/terminal-authority/release/worker-terminal-ownership'
import { workerDockSourceOfSession } from '../runtime/orchestration/dock/worker-dock-source'
import { hashOf } from '../../../luma/guard/guard-core.mjs'
import { deliverFiles, listFiles, type Delivery } from './luma-files'
import { noteChatOf } from './luma-given'
import { callAsChat } from './luma-session-call'
import { startJobWatch, watchDispatch } from './luma-job-watch'
import { leaveChange, readsChangesMidTurn } from './luma-job-changes'
import { lumaJobSpec, requirementLines, shortBrief } from './luma-job-spec'
import { jobView } from './luma-job-view'
import { trustPrograms } from './luma-programs'
import { settleAgyCalls } from '../../../luma/guard/agy-check.mjs'
import { lumaStanding } from './luma-standing'
import { createLumaStore, LumaError, lumaFolder, type LumaStore } from './luma-store'

export type JobRecord = {
  id: string
  person: string
  sessionId: string
  botId: string | null
  title: string
  brief?: string | null
  task: string
  requirements: LumaRequirement[]
  nextRequirement: number
  /** Counts changes to the requirements; a delivery names the one it was checked against. */
  revision: number
  /** Each attempt's dispatch, newest last. */
  dispatches: string[]
  /** The Bot goes on with the result itself. */
  back: boolean
  files: string[]
  hashes: Record<string, string>
  startedAt: number
  changedAt: number
  stopAt: number | null
  startError: string | null
  summary: string | null
  delivered: boolean
  /** What the Bot's chat has not heard yet, told beside the owner's next message. */
  untold: string[]
  /** Why its worker stands still though nobody ended the job. */
  stalled: string | null
  /** The failed attempt this chat already heard of. */
  toldFailure: string | null
}
export type JobsState = { nextId: number; jobs: JobRecord[] }

const JOBS_KEPT = 1_000
/** More at once costs more than it saves, and the owner loses sight of them. */
const MOST_HELPERS = 2
let host: OrcaRuntimeService | null = null
const STOP_START_WAIT_MS = 60_000

let store: LumaStore<JobsState> | null = null
export const jobsStore = (): LumaStore<JobsState> =>
  (store ??= createLumaStore<JobsState>('jobs', () => ({ nextId: 1, jobs: [] })))

/** Dispatches whose result already reached the owner, so their report need not wake the Bot. */
const deliveredDispatches = new Set<string>()

const rootOf = (sessionId: string): string => workerDockSourceOfSession(sessionId)

export async function findJob(jobId: string): Promise<JobRecord> {
  const job = (await jobsStore().read()).jobs.find((entry) => entry.id.toLowerCase() === jobId.toLowerCase())
  if (!job) {
    throw new LumaError('job_not_found', `没有找到 ${jobId} 这件事。`)
  }
  return job
}

const change = (jobId: string, edit: (job: JobRecord) => void): Promise<JobRecord> =>
  jobsStore().update((state) => {
    const job = state.jobs.find((entry) => entry.id === jobId)
    if (!job) {
      throw new LumaError('job_not_found', `没有找到 ${jobId} 这件事。`)
    }
    edit(job)
    job.changedAt = Date.now()
    const dispatchId = job.dispatches.at(-1)
    if (dispatchId) {
      watchDispatch(dispatchId, { jobId: job.id, sessionId: job.sessionId, back: job.back })
    }
    return structuredClone(job)
  })

export const workerSessionOf = (runtime: OrcaRuntimeService, dispatchId: string | undefined): string | null =>
  (dispatchId && runtime.getOrchestrationDb().getDispatchContextById(dispatchId)?.assignee_orca_session_id) || null

/** The job a worker's chat works on now. */
export async function jobOfWorker(
  runtime: OrcaRuntimeService,
  sessionId: string
): Promise<{ job: JobRecord; dispatchId: string } | null> {
  for (const job of (await jobsStore().read()).jobs.toReversed()) {
    const dispatchId = job.dispatches.at(-1)
    if (dispatchId && workerSessionOf(runtime, dispatchId) === sessionId) {
      return { job, dispatchId }
    }
  }
  return null
}

/** The owner's chat a helper works for; null for any other chat. */
export const lumaSentBy = async (sessionId: string): Promise<string | null> =>
  host ? ((await jobOfWorker(host, sessionId))?.job.sessionId ?? null) : null

/** Every chat that worked on a job. */
export function sessionsOfJob(runtime: OrcaRuntimeService, job: JobRecord): Set<string> {
  return new Set(job.dispatches.flatMap((id) => workerSessionOf(runtime, id) ?? []))
}

const LOOK_IN_MS = 60_000
const STUCK_MS = 5 * 60_000
/** Jobs already spoken of, by the attempt that stood still. */
const spokenOf = new Set<string>()

/** Says so once when a helper has given no sign of life for minutes, and keeps its card telling how long. */
export async function lookIn(runtime: OrcaRuntimeService, now = Date.now()): Promise<void> {
  const chats = getStructuredAgentSessionHost()
  let quiet = false
  for (const job of (await jobsStore().read()).jobs.slice(-50)) {
    const attempt = job.dispatches.at(-1)
    const worker = !job.delivered && !job.stopAt && !job.stalled ? workerSessionOf(runtime, attempt) : null
    const summary = worker ? chats?.readStatusSummary(worker) : null
    const still = summary?.status === 'working' ? now - summary.updatedAt : 0
    quiet ||= still > LOOK_IN_MS
    if (attempt && still > STUCK_MS && !spokenOf.has(attempt)) {
      spokenOf.add(attempt)
      const text = `「${job.title}」${Math.floor(still / 60_000)} 分钟没动静，可能卡住了，也可能在跑很久的程序。不想等就点停止，再点继续。`
      writeInChat(job.sessionId, { kind: 'status', text }, `luma-note:stuck-${job.id}`)
      await change(job.id, (entry) => entry.untold.push(`${job.id}${text}`))
    }
  }
  if (quiet) {
    // Nothing changed, but the cards say how long it has been.
    await jobsStore().update(() => undefined)
  }
}

/** Picks up the jobs of earlier runs, and keeps what stalls a worker on its job. */
export async function startJobs(runtime: OrcaRuntimeService): Promise<void> {
  host = runtime
  setInterval(() => void lookIn(runtime).catch((error: unknown) => console.warn('[luma] helpers not looked in on', error)), LOOK_IN_MS).unref()
  startJobWatch(runtime, (jobId, reason) => {
    void change(jobId, (job) => {
      job.stalled = reason
    }).catch((error: unknown) => console.warn('[luma] a stalled job was not noted', jobId, error))
  })
  for (const job of (await jobsStore().read()).jobs) {
    const dispatchId = job.dispatches.at(-1)
    if (dispatchId) {
      watchDispatch(dispatchId, { jobId: job.id, sessionId: job.sessionId, back: job.back })
    }
  }
}

// ——— Starting ———

export type JobStart = {
  sessionId: string
  title: string
  task: string
  brief?: string
  files?: readonly string[]
  back?: boolean
}

export async function startJob(runtime: OrcaRuntimeService, input: JobStart): Promise<JobRecord> {
  if (await jobOfWorker(runtime, input.sessionId)) {
    throw new LumaError('nested_job', '你正在做别人交代的事，不能再往下派。自己做完它。')
  }
  const going = (await jobsOfChat(runtime, rootOf(input.sessionId))).filter(({ state }) => state === 'working' || state === 'needs-you' || state === 'stopping')
  if (going.length >= MOST_HELPERS) {
    throw new LumaError('enough_helpers', `已经有 ${going.length} 个帮手在做了（${going.map(({ id, title }) => `${id} ${title}`).join('；')}）。这一块自己做，或者等它们做完。`)
  }
  const at = Date.now()
  const files = (input.files ?? []).filter((path) => isAbsolute(path))
  const job = await jobsStore().update((state) => {
    const record: JobRecord = {
      id: `J${state.nextId}`,
      person: LUMA_OWNER,
      sessionId: rootOf(input.sessionId),
      botId: botOfSession(runtime.bots, input.sessionId)?.id ?? null,
      title: input.title.trim().replace(/^正在/, ''),
      brief: shortBrief(input.brief ?? input.task),
      task: input.task.trim(),
      requirements: [{ id: 'R1', text: input.task.trim(), at, by: 'bot', via: 'chat' }],
      nextRequirement: 2,
      revision: 1,
      dispatches: [],
      back: input.back === true,
      files,
      hashes: Object.fromEntries(files.flatMap((path) => [[path, hashOf(path)]].filter(([, hash]) => hash))),
      startedAt: at,
      changedAt: at,
      stopAt: null,
      startError: null,
      summary: null,
      delivered: false,
      untold: [],
      stalled: null,
      toldFailure: null
    }
    // A start that never ran is replaced by its next try, not left beside it.
    const unstarted = state.jobs.findLast(
      (entry) =>
        entry.sessionId === record.sessionId &&
        entry.startError !== null &&
        entry.dispatches.length === 0 &&
        at - entry.startedAt < 10 * 60_000
    )
    if (unstarted) {
      const again = { ...record, id: unstarted.id }
      state.jobs = [...state.jobs.filter((entry) => entry !== unstarted), again]
      return structuredClone(again)
    }
    state.nextId += 1
    state.jobs = [...state.jobs, record].slice(-JOBS_KEPT)
    return structuredClone(record)
  })
  return launch(runtime, job, input.sessionId)
}

/** A worker runs in the shared Home project: in the Bot's own folder it would be given the Bot's whole rules. */
function workPlace(): string {
  const home = join(homedir(), 'orca', 'projects', 'Home')
  return existsSync(home) ? `path:${home}` : 'current'
}

async function launch(
  runtime: OrcaRuntimeService,
  job: JobRecord,
  sessionId: string
): Promise<JobRecord> {
  const chats = getStructuredAgentSessionHost()
  const record = chats?.deps.store.getRecord(sessionId)
  const agent = record?.provider ?? botOfSession(runtime.bots, sessionId)?.agent
  const picked = chats?.readStatusSummary(sessionId)?.model ?? record?.options?.model
  const tuple = typeof picked === 'string' ? parseDshModelTuple(picked) : null
  const model = tuple ? tuple.join('/') : typeof picked === 'string' ? picked : undefined
  try {
    const receipt = await callAsChat<{ dispatchId?: string; state?: string; lastError?: string }>(
      runtime,
      sessionId,
      'orchestration.workerStart',
      {
        spec: lumaJobSpec(job, lumaStanding(sessionId)?.workspace ?? null),
        taskTitle: job.title,
        worktree: workPlace(),
        agent,
        ...(model ? { model } : {})
      }
    )
    const worker = workerSessionOf(runtime, receipt.dispatchId)
    if (worker && job.botId) {
      await noteChatOf(worker, job.botId)
    }
    return await change(job.id, (entry) => {
      if (receipt.dispatchId) {
        entry.dispatches.push(receipt.dispatchId)
      }
      if (receipt.state !== 'ready' && receipt.state !== 'starting') {
        entry.startError = receipt.lastError ?? '没能开工'
      }
    })
  } catch (error) {
    console.warn('[luma] a job did not start', job.id, error)
    return change(job.id, (entry) => {
      entry.startError = error instanceof Error ? error.message : String(error)
    })
  }
}

export async function retryJob(runtime: OrcaRuntimeService, jobId: string): Promise<JobRecord> {
  const job = await findJob(jobId)
  if (['working', 'stopping', 'needs-you'].includes((await viewOf(runtime, job)).state)) {
    throw new LumaError('job_running', '正在处理，无需重试。')
  }
  // An attempt a restart cut off still holds its place until it is stopped.
  const last = job.dispatches.at(-1)
  const lastState = last ? runtime.getOrchestrationDb().getWorkerDispatch(last)?.state : undefined
  if (last && lastState && !WORKER_SETTLED_STATE_SET.has(lastState)) {
    await stopWorkerAndHelpers(runtime, last, undefined).catch(() => undefined)
  }
  const again = await change(job.id, (entry) => {
    entry.startError = null
    entry.stopAt = null
    entry.stalled = null
    entry.delivered = false
    entry.startedAt = Date.now()
    entry.hashes = Object.fromEntries(entry.files.flatMap((path) => [[path, hashOf(path)]].filter(([, hash]) => hash)))
  })
  return launch(runtime, again, again.sessionId)
}

// ——— Changing the requirements ———

export async function addRequirement(
  runtime: OrcaRuntimeService,
  input: { jobId: string; text: string; replaces?: 'all' | string[]; brief?: string; byBot: boolean }
): Promise<JobRecord> {
  const before = await findJob(input.jobId)
  if ((await viewOf(runtime, before)).state === 'stopping') {
    throw new LumaError('job_stopping', '正在停止，请稍后重试。')
  }
  const job = await change(before.id, (entry) => {
    const voided = (item: LumaRequirement): boolean =>
      input.replaces === 'all' || (input.replaces ?? []).some((id) => id.toLowerCase() === item.id.toLowerCase())
    entry.requirements = [
      ...entry.requirements.filter((item) => !voided(item)),
      { id: `R${entry.nextRequirement}`, text: input.text.trim(), at: Date.now(), by: 'owner', via: input.byBot ? 'chat' : 'card' }
    ]
    entry.brief = shortBrief(input.brief ?? input.text) ?? entry.brief
    entry.nextRequirement += 1
    entry.revision += 1
    entry.delivered = false
    entry.stalled = null
    if (!input.byBot) {
      entry.untold.push(`主人给 ${entry.id}「${entry.title}」补充了：${input.text.trim()}（已送到，不用你转达）`)
    }
  })
  const dispatchId = job.dispatches.at(-1)
  if (!dispatchId || job.startError || job.stopAt) {
    // Nothing is running to tell: the next attempt starts from the new requirements.
    return retryJob(runtime, job.id)
  }
  const text = `以前的要求全部作废，只按下面这份做；已经做好的部分能用就留着，不符合的改掉。\n${requirementLines(job)}\n\n交付时用 --rev ${job.revision}。`
  const worker = workerSessionOf(runtime, dispatchId)
  if (worker && readsChangesMidTurn(worker)) {
    void leaveChange(worker, text)
      .then(async (read) => {
        const now = read ? null : await findJob(job.id)
        // Stopped or told something newer meanwhile: the old words would only wake it again.
        return now && !now.stopAt && now.revision === job.revision ? mailChange(runtime, job, dispatchId, text) : undefined
      })
      .catch((error: unknown) => console.warn('[luma] new requirements not delivered', job.id, error))
    return job
  }
  return mailChange(runtime, job, dispatchId, text)
}

async function mailChange(
  runtime: OrcaRuntimeService,
  job: JobRecord,
  dispatchId: string,
  body: string
): Promise<JobRecord> {
  const receipt = await callAsChat<{ dispatchId?: string }>(runtime, job.sessionId, 'orchestration.send', {
    to: `dispatch:${dispatchId}`,
    type: 'handoff',
    subject: `主人改了要求（第 ${job.revision} 版）`,
    body,
    interrupt: true
  })
  // A finished worker goes on under a new dispatch.
  const next = receipt.dispatchId
  return next && next !== dispatchId ? change(job.id, (entry) => entry.dispatches.push(next)) : job
}

// ——— Stopping ———

export async function stopJob(
  runtime: OrcaRuntimeService,
  jobId: string,
  byBot = false
): Promise<{ job: JobRecord; done: Promise<void> }> {
  const found = await findJob(jobId)
  if (!['working', 'needs-you'].includes((await viewOf(runtime, found)).state)) {
    return { job: found, done: Promise.resolve() }
  }
  const job = await change(found.id, (entry) => {
    entry.stopAt = Date.now()
    if (!byBot) {
      entry.untold.push(`主人停掉了 ${entry.id}「${entry.title}」，不要再继续它`)
    }
  })
  return { job, done: stopDispatches(runtime, job).then(() => jobsStore().update(() => undefined)) }
}

async function stopDispatches(runtime: OrcaRuntimeService, job: JobRecord): Promise<void> {
  const db = runtime.getOrchestrationDb()
  const deadline = Date.now() + STOP_START_WAIT_MS
  // A worker still starting can't be stopped yet; it is as soon as its start ends.
  for (;;) {
    const dispatchId = (await findJob(job.id)).dispatches.at(-1)
    const state = dispatchId ? db.getWorkerDispatch(dispatchId)?.state : undefined
    if (dispatchId && state && state !== 'starting') {
      if (!WORKER_SETTLED_STATE_SET.has(state)) {
        await stopWorkerAndHelpers(runtime, dispatchId, undefined).catch((error: unknown) => {
          console.warn('[luma] stopping a job failed', job.id, error)
        })
      }
      return
    }
    if (Date.now() > deadline) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
}

/** Stops everything behind a chat. The chat's own turn goes first, so it can start nothing more. */
export async function stopAllJobs(
  runtime: OrcaRuntimeService,
  sessionId: string,
  stopTurn: (sessionId: string) => Promise<boolean>
): Promise<{ jobs: JobRecord[]; done: Promise<unknown> }> {
  await stopTurn(sessionId).catch((error: unknown) => {
    console.warn("[luma] stopping the chat's turn failed", error)
  })
  const root = rootOf(sessionId)
  const mine = (await jobsStore().read()).jobs.filter((job) => job.sessionId === root)
  const stops = await Promise.all(mine.map((job) => stopJob(runtime, job.id)))
  // Workers this chat started without Luma's own command stop too.
  const db = runtime.getOrchestrationDb()
  const known = new Set(mine.flatMap((job) => job.dispatches))
  const others = db.db
    .prepare(
      "SELECT dispatch_id FROM worker_dock_facts WHERE source = ? AND state IN ('starting', 'ready', 'stopping')"
    )
    .all(root)
    .map((row) => String(row.dispatch_id))
    .filter((id) => !known.has(id))
  return {
    jobs: stops.map(({ job }) => job),
    done: Promise.allSettled([
      ...stops.map(({ done }) => done),
      ...others.map((id) => stopWorkerAndHelpers(runtime, id, undefined))
    ])
  }
}

// ——— Delivering ———

/** How the work is arranged behind the chat, which its result never mentions. */
export const INSIDE_WORDS = /\borca (?:luma|orchestration|bot)\b|--(?:brief|rev)\b|(?:SOUL|MEMORY)\.md|临时工|子代理|协调者|worker_done/i

export async function deliver(
  runtime: OrcaRuntimeService,
  input: { sessionId: string; summary: string; revision: number; files: Delivery[]; checked: string }
): Promise<{ jobId: string | null; taskId: string | null; dispatchId: string | null; files: LumaFile[] }> {
  const work = await jobOfWorker(runtime, input.sessionId)
  const job = work?.job
  if (job && job.stopAt) {
    throw new LumaError('job_stopped', '主人已经停掉这件事，不要交付。')
  }
  if (job && job.revision !== input.revision) {
    throw new LumaError(
      'requirements_changed',
      `要求已经改到第 ${job.revision} 版，先按它改好、对照自查，再用 --rev ${job.revision} 交付：\n${requirementLines(job)}`
    )
  }
  if (!job?.back && INSIDE_WORDS.test(input.summary)) {
    throw new LumaError(
      'inside_words',
      '结果里提到了内部命令、内部文件或分工，主人看不懂。只留结论，用「我」的口气重写 --summary，再交一次。'
    )
  }
  settleAgyCalls({ folder: lumaFolder(), sessionId: input.sessionId })
  await trustPrograms(input.files.map((file) => dirname(file.path)))
  const chat = job?.sessionId ?? rootOf(input.sessionId)
  const botId = job?.botId ?? botOfSession(runtime.bots, input.sessionId)?.id ?? null
  const files = await deliverFiles(
    input.files,
    { sessionId: chat, botId, jobId: job?.id ?? null },
    { at: job?.startedAt ?? Date.now(), hashes: job?.hashes ?? {} }
  )
  if (!work || !job) {
    return { jobId: null, taskId: null, dispatchId: null, files }
  }
  await change(job.id, (entry) => {
    entry.summary = input.summary
    entry.delivered = true
    entry.files = [...new Set([...entry.files, ...files.map((file) => file.path)])]
    if (!entry.back) {
      entry.untold.push(
        `${entry.id}「${entry.title}」做完了，结果已直接给主人看过，不用复述。摘要：${input.summary}${files.map((file) => `\n文件：${file.path}${file.note ? `（${file.note}）` : ''}`).join('')}`
      )
    }
  })
  if (!job.back) {
    deliveredDispatches.add(work.dispatchId)
    writeInChat(
      job.sessionId,
      {
        kind: 'status',
        text: [input.summary, ...files.map((file) => `文件：${file.path}${file.note ? `\n${file.note}` : ''}`)].join('\n')
      },
      `luma-job:${job.id}`
    )
  }
  return {
    jobId: job.id,
    taskId: runtime.getOrchestrationDb().getDispatchContextById(work.dispatchId)?.task_id ?? null,
    dispatchId: work.dispatchId,
    files
  }
}

/** Whether a worker's accepted report needs no Bot turn: its result is already in front of the owner. */
export const reportAlreadyDelivered = (dispatchId: string | undefined): boolean =>
  dispatchId !== undefined && deliveredDispatches.delete(dispatchId)

// ——— What the chat hears, and what the owner sees ———

/** Job news for this chat's next turn, and how to mark it told. */
export async function untoldNews(sessionId: string): Promise<{ text: string; told: () => void } | null> {
  const root = rootOf(sessionId)
  const mine = (await jobsStore().read()).jobs.filter((job) => job.sessionId === root)
  const failed = new Map<string, string>()
  for (const job of mine.slice(-20)) {
    const attempt = job.dispatches.at(-1) ?? 'none'
    const view = job.back || !host || job.toldFailure === attempt ? null : await viewOf(host, job)
    if (view?.state === 'failed') {
      failed.set(job.id, `${job.id}「${job.title}」没做成：${view.reason ?? '中途出错'}。主人在卡片上看得到，也能点再试一次`)
    }
  }
  const news = mine.filter((job) => job.untold.length > 0 || failed.has(job.id))
  if (news.length === 0) {
    return null
  }
  const counts = new Map(news.map((job) => [job.id, job.untold.length]))
  return {
    text: `[你之前派出去的事有新进展。]\n${news.flatMap((job) => [...job.untold, failed.get(job.id) ?? []].flat()).join('\n')}`,
    told: () => {
      void jobsStore()
        .update((state) => {
          for (const job of state.jobs) {
            job.untold.splice(0, counts.get(job.id) ?? 0)
            if (failed.has(job.id)) {
              job.toldFailure = job.dispatches.at(-1) ?? 'none'
            }
          }
        })
        .catch((error: unknown) => console.warn('[luma] job news not marked told', error))
    }
  }
}

export async function viewOf(runtime: OrcaRuntimeService, job: JobRecord): Promise<LumaJob> {
  return jobView(runtime, job, await listFiles({ jobId: job.id }))
}

export async function jobsOfChat(runtime: OrcaRuntimeService, sessionId: string): Promise<LumaJob[]> {
  const root = rootOf(sessionId)
  const jobs = (await jobsStore().read()).jobs.filter((job) => job.sessionId === root)
  return Promise.all(jobs.slice(-50).map((job) => viewOf(runtime, job)))
}
