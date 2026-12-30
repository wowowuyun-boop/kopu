// Luma's own methods: jobs, the shared notebook, files, saved copies, backups and pages.
import { DiagnosticAction, FaultReport, FeatureAction, NetworkAction } from '../../../../shared/luma/diagnostics'
import { diagnostics } from '../../../luma/luma-export'
import { logEvent, logFault } from '../../../luma/luma-diagnostics'
import { network } from '../../../luma/luma-network'
import { join } from 'node:path'
import {
  LumaAskBot,
  LumaBackupRestore,
  LumaBotApply,
  LumaBotDuty,
  LumaBotEdit,
  LumaBotMake,
  LumaBotShow,
  LumaBotUndo,
  LumaChat,
  LumaDeliver,
  LumaFaceGive,
  LumaFaceSet,
  LumaFilesFind,
  LumaFilesList,
  LumaJobAdd,
  LumaJobRef,
  LumaJobStart,
  LumaKeySet,
  LumaMadeProgram,
  LumaModelServiceProbe,
  LumaModelServiceRemove,
  LumaModelServiceSave,
  LumaRecall,
  LumaRefer,
  LumaQuestionAnswer,
  LumaUndoList,
  LumaUndoRestore
} from '../../../../shared/luma/luma-contract'
import { botOfSession } from '../../../bots/bot-session-tabs'
import { listBackups, planRestore, runBackup } from '../../../luma/luma-backup'
import { lumaAbout } from '../../../luma/luma-about'
import { chooseClaude, claudeChoice, saveClaudeKey } from '../../../luma/luma-claude'
import { tryDeepSeekKey } from '../../../luma/luma-key-check'
import { replaceKey, savedKeys } from '../../../luma/luma-keys'
import { refreshDshRuntime, refreshKeyedRuntime } from '../../../luma/luma-dsh-refresh'
import {
  listModelServices,
  probeModelService,
  removeModelService,
  saveModelService
} from '../../../luma/luma-model-services'
import { canOpenMade, openMade } from '../../../luma/luma-open-made'
import { findMadeNow, listFiles } from '../../../luma/luma-files'
import { botHomeFolder } from '../../../bots/bot-home'
import {
  addRequirement,
  deliver,
  findJob,
  jobsOfChat,
  retryJob,
  sessionsOfJob,
  startJob,
  stopAllJobs,
  stopJob,
  viewOf
} from '../../../luma/luma-jobs'
import { lumaPages } from '../../../luma/luma-pages'
import { answerQuestion } from '../../../luma/luma-questions'
import { chatStatus } from '../../../luma/luma-status'
import { stopChatTurn } from '../../../luma/luma-session-call'
import { listSaved, restoreRows, savedRows } from '../../../luma/luma-undo'
import {
  defineMethod,
  defineStreamingMethod,
  InvalidArgumentError,
  notShared,
  type RpcContext
} from '../core'
import { isAgentRpcCaller } from '../callers/rpc-caller-identity'
import { runtimeBotChats } from '../../../bots/bot-chat-session'
import { applyEdit, makeBot, proposeEdit, showBot, undoEdit } from '../../../luma/luma-bot-maker'
import { giveFace, lumaFacesOf, setFace } from '../../../luma/luma-faces'
import { firstBots } from '../../../luma/luma-first-bots'
import { askBot } from '../../../luma/luma-mail'
import { setDuty } from '../../../luma/luma-soul'
import { recall } from '../../../luma/luma-recall'
import { usualWorkspace, workFolders } from '../../../luma/luma-workspace'

const LIVE_MS = 700
const access = notShared('workspace')

/** The chat an agent's command names; the interface and the owner's own terminal name none. */
const byAgent = (context: RpcContext, sessionId: string | undefined): boolean =>
  sessionId !== undefined || isAgentRpcCaller(context.caller)

function lumaRoot(): string {
  const root = process.env.LUMA_ROOT
  if (!root) {
    throw new InvalidArgumentError('只有 Luma 里能用。')
  }
  return root
}

/** Emits what `read` gives now and again whenever it differs, until the listener leaves. */
export async function live(
  context: RpcContext,
  emit: (value: unknown) => void,
  read: () => Promise<unknown>
): Promise<void> {
  const { signal } = context
  let last = ''
  while (!signal?.aborted) {
    const value = await read().catch((error: unknown) => {
      console.warn('[luma] live read failed', error)
      return undefined
    })
    const text = JSON.stringify(value)
    if (value !== undefined && text !== last && !signal?.aborted) {
      last = text
      emit(value)
    }
    await new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', done)
        resolve()
      }
      const timer = setTimeout(done, LIVE_MS)
      signal?.addEventListener('abort', done, { once: true })
    })
  }
}

function desktopOnly(context: RpcContext): void {
  if (context.caller?.kind !== 'desktop' || context.plugin !== undefined) {
    throw new InvalidArgumentError('只能在 Kopu 窗口里操作。')
  }
}

export const LUMA_METHODS = [
  defineMethod({
    name: 'luma.diagnostics',
    ...access,
    params: DiagnosticAction,
    handler: async ({ action, note, revision }, context) => {
      desktopOnly(context)
      return diagnostics(lumaRoot(), action, note, revision)
    }
  }),
  defineMethod({
    name: 'luma.network',
    ...access,
    params: NetworkAction,
    handler: async ({ value }, context) => {
      desktopOnly(context)
      return network(lumaRoot(), value)
    }
  }),
  defineMethod({
    name: 'luma.feature',
    ...access,
    params: FeatureAction,
    handler: async ({ step }, context) => {
      desktopOnly(context)
      logEvent('feature', { step, times: 1 })
      return {}
    }
  }),
  defineMethod({
    name: 'luma.fault',
    ...access,
    params: FaultReport,
    handler: async (fault, context) => {
      desktopOnly(context)
      logFault('page', fault)
      return {}
    }
  }),
  defineMethod({
    name: 'luma.jobs.list',
    ...access,
    params: LumaChat,
    handler: async ({ sessionId }, { runtime }) => ({ jobs: await jobsOfChat(runtime, sessionId) })
  }),
  defineStreamingMethod({
    name: 'luma.jobs.subscribe',
    ...access,
    params: LumaChat,
    handler: ({ sessionId }, context, emit) =>
      live(context, emit, async () => ({ jobs: await jobsOfChat(context.runtime, sessionId) }))
  }),
  defineMethod({
    name: 'luma.jobs.start',
    ...access,
    params: LumaJobStart,
    handler: async (params, { runtime }) => {
      const job = await startJob(runtime, {
        sessionId: params.callerSessionId,
        title: params.title,
        task: params.task,
        brief: params.brief,
        files: params.files,
        back: params.back
      })
      return { job: await viewOf(runtime, job) }
    }
  }),
  defineMethod({
    name: 'luma.jobs.add',
    ...access,
    params: LumaJobAdd,
    handler: async (params, context) => ({
      job: await viewOf(
        context.runtime,
        await addRequirement(context.runtime, {
          ...params,
          byBot: byAgent(context, params.callerSessionId)
        })
      )
    })
  }),
  defineMethod({
    name: 'luma.jobs.stop',
    ...access,
    params: LumaJobRef,
    handler: async ({ jobId }, context) => {
      const { job } = await stopJob(context.runtime, jobId, isAgentRpcCaller(context.caller))
      return { job: await viewOf(context.runtime, job) }
    }
  }),
  defineMethod({
    name: 'luma.jobs.stopAll',
    ...access,
    params: LumaChat,
    handler: async ({ sessionId }, context) => {
      // A Bot asked to stop everything can't cut off its own reply.
      const stopTurn = isAgentRpcCaller(context.caller) ? async () => false : stopChatTurn
      const { jobs } = await stopAllJobs(context.runtime, sessionId, stopTurn)
      return { jobs: await Promise.all(jobs.map((job) => viewOf(context.runtime, job))) }
    }
  }),
  defineMethod({
    name: 'luma.jobs.retry',
    ...access,
    params: LumaJobRef,
    handler: async ({ jobId }, { runtime }) => ({
      job: await viewOf(runtime, await retryJob(runtime, jobId))
    })
  }),
  defineMethod({
    name: 'luma.deliver',
    ...access,
    params: LumaDeliver,
    handler: (params, { runtime }) =>
      deliver(runtime, {
        sessionId: params.callerSessionId,
        summary: params.summary,
        revision: params.revision,
        files: params.files,
        checked: params.checked
      })
  }),
  defineMethod({
    name: 'luma.status.read',
    ...access,
    params: LumaChat,
    handler: ({ sessionId }, { runtime }) => chatStatus(runtime, sessionId)
  }),
  defineStreamingMethod({
    name: 'luma.status.subscribe',
    ...access,
    params: LumaChat,
    handler: ({ sessionId }, context, emit) =>
      live(context, emit, () => chatStatus(context.runtime, sessionId))
  }),
  defineMethod({
    name: 'luma.question.answer',
    ...access,
    params: LumaQuestionAnswer,
    handler: async (params, context) => {
      if (isAgentRpcCaller(context.caller) || context.caller?.kind === 'local-cli') {
        throw new InvalidArgumentError('只有主人能在 Luma 里回答。')
      }
      await answerQuestion(params.sessionId, params.questionId, params.optionId)
      return { answered: true }
    }
  }),
  defineMethod({
    name: 'luma.files.list',
    ...access,
    params: LumaFilesList,
    handler: async (params) => ({ files: await listFiles(params) })
  }),
  defineMethod({
    name: 'luma.recall',
    ...access,
    params: LumaRecall,
    handler: async ({ callerSessionId, query }, { runtime }) => ({
      lines: await recall(
        runtime,
        { sessionId: callerSessionId, botId: botOfSession(runtime.bots, callerSessionId)?.id ?? '' },
        query
      )
    })
  }),
  defineMethod({
    name: 'luma.ask',
    ...access,
    params: LumaAskBot,
    handler: ({ callerSessionId, bot, question }, { runtime }) =>
      askBot(runtime, { sessionId: callerSessionId, bot, question })
  }),
  defineMethod({
    name: 'luma.bot.make',
    ...access,
    params: LumaBotMake,
    handler: ({ callerSessionId, ...params }, { runtime }) => makeBot(runtime, { sessionId: callerSessionId, ...params })
  }),
  defineMethod({
    name: 'luma.bot.show',
    ...access,
    params: LumaBotShow,
    handler: ({ callerSessionId, bot }, { runtime }) => showBot(runtime, callerSessionId, bot)
  }),
  defineMethod({
    name: 'luma.bot.edit',
    ...access,
    params: LumaBotEdit,
    handler: ({ callerSessionId, bot, edit }, { runtime }) =>
      proposeEdit(runtime, { sessionId: callerSessionId, bot, edit })
  }),
  defineMethod({
    name: 'luma.bot.apply',
    ...access,
    params: LumaBotApply,
    handler: ({ callerSessionId }, { runtime }) => applyEdit(runtime, callerSessionId)
  }),
  defineMethod({
    name: 'luma.bot.undo',
    ...access,
    params: LumaBotUndo,
    handler: ({ callerSessionId, bot }, { runtime }) => undoEdit(runtime, { sessionId: callerSessionId, bot })
  }),
  defineStreamingMethod({
    name: 'luma.faces.subscribe',
    ...access,
    params: null,
    handler: (_params, context, emit) =>
      live(context, emit, async () => ({ faces: await lumaFacesOf(context.runtime.bots.list()) }))
  }),
  defineMethod({
    name: 'luma.faces.give',
    ...access,
    params: LumaFaceGive,
    handler: async ({ botId }, { runtime }) => {
      await giveFace(runtime.bots.list(), botId)
      return { given: true }
    }
  }),
  defineMethod({
    name: 'luma.faces.set',
    ...access,
    params: LumaFaceSet,
    handler: async ({ botId, face }, context) => {
      if (isAgentRpcCaller(context.caller)) {
        throw new InvalidArgumentError('只有主人能在 Luma 里换头像。')
      }
      await setFace(botId, face)
      return { saved: true }
    }
  }),
  defineMethod({
    name: 'luma.bot.duty',
    ...access,
    params: LumaBotDuty,
    handler: async ({ botId, duty }, context) => {
      const bot = context.runtime.bots.list().find((entry) => entry.id === botId)
      if (isAgentRpcCaller(context.caller) || !bot) {
        throw new InvalidArgumentError('只有主人能在 Luma 里改。')
      }
      await setDuty(bot, duty, (await firstBots(context.runtime.bots.list())).helper === bot.id)
      return { saved: true }
    }
  }),
  defineMethod({
    name: 'luma.refer',
    ...access,
    params: LumaRefer,
    handler: async ({ botId, text }, context) => {
      if (isAgentRpcCaller(context.caller)) {
        throw new InvalidArgumentError('只有主人能把话转过去。')
      }
      const { sessionId } = await runtimeBotChats(context.runtime).sendToChat(botId, 'owner', text)
      return { sessionId }
    }
  }),
  defineMethod({
    name: 'luma.undo.list',
    ...access,
    params: LumaUndoList,
    handler: async (params, { runtime }) => {
      const sessions = params.jobId
        ? sessionsOfJob(runtime, await findJob(params.jobId))
        : params.sessionId
          ? new Set([
              params.sessionId,
              ...(await jobsOfChat(runtime, params.sessionId)).map((job) => job.id)
            ])
          : undefined
      if (sessions && params.sessionId) {
        for (const job of await jobsOfChat(runtime, params.sessionId)) {
          sessionsOfJob(runtime, await findJob(job.id)).forEach((id) => sessions.add(id))
        }
      }
      return { copies: await listSaved({ sessions, path: params.path, limit: params.limit }) }
    }
  }),
  defineMethod({
    name: 'luma.undo.restore',
    ...access,
    params: LumaUndoRestore,
    handler: async (params, { runtime }) => {
      const rows = await savedRows()
      if (params.id) {
        return { restored: await restoreRows(rows.filter((row) => row.id === params.id)) }
      }
      if (!params.jobId) {
        throw new InvalidArgumentError('要写明改回哪一处。')
      }
      const job = await findJob(params.jobId)
      const sessions = sessionsOfJob(runtime, job)
      return {
        restored: await restoreRows(
          rows.filter(
            (row) => row.jobId === job.id || (row.sessionId != null && sessions.has(row.sessionId))
          )
        )
      }
    }
  }),
  defineMethod({
    name: 'luma.backup.list',
    ...access,
    params: null,
    handler: async () => ({ backups: await listBackups(lumaRoot()) })
  }),
  defineMethod({
    name: 'luma.backup.run',
    ...access,
    params: null,
    handler: async () => ({ backup: await runBackup(lumaRoot(), 'manual', new Date(), await usualWorkspace()) })
  }),
  defineMethod({
    name: 'luma.backup.restore',
    ...access,
    params: LumaBackupRestore,
    handler: async ({ id }, context) => {
      if (isAgentRpcCaller(context.caller)) {
        throw new InvalidArgumentError('只有主人能恢复备份。')
      }
      await planRestore(lumaRoot(), id)
      return { onNextStart: true }
    }
  }),
  defineMethod({
    name: 'luma.about.read',
    ...access,
    params: null,
    handler: async (_params, { runtime }) => {
      const bots = runtime.bots.list()
      return lumaAbout(lumaRoot(), bots, (await firstBots(bots)).helper)
    }
  }),
  defineMethod({
    name: 'luma.keys.list',
    ...access,
    params: null,
    handler: async () => ({
      keys: [...await savedKeys(join(lumaRoot(), 'home')), await claudeChoice()]
    })
  }),
  defineMethod({
    name: 'luma.keys.set',
    ...access,
    params: LumaKeySet,
    handler: async (params, context) => {
      if (isAgentRpcCaller(context.caller) || context.caller?.kind === 'local-cli') {
        throw new InvalidArgumentError('只有主人能在 Luma 里换密钥。')
      }
      if (params.provider === 'claude') {
        lumaRoot()
        if ('action' in params) {
          desktopOnly(context)
          await chooseClaude(params.action)
        } else await saveClaudeKey(params.key)
        await refreshKeyedRuntime('claude')
        return { keys: [await claudeChoice()] }
      }
      const keys = await replaceKey(join(lumaRoot(), 'home'), params.key, params.check ? tryDeepSeekKey : undefined)
      await refreshDshRuntime()
      return { keys }
    }
  }),
  defineMethod({
    name: 'luma.services.list',
    ...access,
    params: null,
    handler: async () => ({ services: await listModelServices(join(lumaRoot(), 'home')) })
  }),
  defineMethod({
    name: 'luma.services.probe',
    ...access,
    params: LumaModelServiceProbe,
    handler: async (params, context) => {
      if (isAgentRpcCaller(context.caller) || context.caller?.kind === 'local-cli') {
        throw new InvalidArgumentError('只有主人能在 Luma 里管理模型服务。')
      }
      return { models: await probeModelService(join(lumaRoot(), 'home'), params) }
    }
  }),
  defineMethod({
    name: 'luma.services.save',
    ...access,
    params: LumaModelServiceSave,
    handler: async (params, context) => {
      if (isAgentRpcCaller(context.caller) || context.caller?.kind === 'local-cli') {
        throw new InvalidArgumentError('只有主人能在 Luma 里管理模型服务。')
      }
      const services = await saveModelService(join(lumaRoot(), 'home'), params)
      await refreshDshRuntime()
      return { services }
    }
  }),
  defineMethod({
    name: 'luma.services.remove',
    ...access,
    params: LumaModelServiceRemove,
    handler: async ({ id }, context) => {
      if (isAgentRpcCaller(context.caller) || context.caller?.kind === 'local-cli') {
        throw new InvalidArgumentError('只有主人能在 Luma 里管理模型服务。')
      }
      const services = await removeModelService(join(lumaRoot(), 'home'), id)
      await refreshDshRuntime()
      return { services }
    }
  }),
  defineMethod({
    name: 'luma.files.find',
    ...access,
    params: LumaFilesFind,
    handler: async ({ botId, names }, { runtime }) => {
      const bot = runtime.bots.list().find((entry) => entry.id === botId)
      return { paths: bot ? await findMadeNow(names, botHomeFolder(bot), Date.now(), await workFolders(bot.id)) : {} }
    }
  }),
  defineMethod({
    name: 'luma.program.check',
    ...access,
    params: LumaMadeProgram,
    handler: async ({ botId, path }) => ({ can: await canOpenMade(botId, path) })
  }),
  defineMethod({
    name: 'luma.program.open',
    ...access,
    params: LumaMadeProgram,
    handler: async ({ botId, path }, context) => {
      // A Bot's command line is refused with everyone else's: the press is the owner's own.
      if (context.caller?.kind !== 'desktop' || isAgentRpcCaller(context.caller)) {
        throw new InvalidArgumentError('只有主人能在聊天里点开程序。')
      }
      await openMade(botId, path)
      return { opened: true }
    }
  }),
  defineMethod({
    name: 'luma.pages.list',
    ...access,
    params: null,
    handler: async () => ({ pages: lumaPages() })
  })
] as const
