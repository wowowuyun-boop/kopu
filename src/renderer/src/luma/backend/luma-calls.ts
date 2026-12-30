// Luma 自己的后台方法，一处写全。字段以 shared/luma/luma-contract.ts 为准。
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { botHostTarget } from '@/lib/bot-hosts'
import type {
  LumaAbout,
  LumaBackup,
  LumaJob,
  LumaKey,
  ClaudeAction,
  LumaModelService,
  LumaModelServiceModel,
  LumaStatus
} from '../../../../shared/luma/luma-contract'
import type {
  LumaBalance,
  LumaBotCard,
  LumaCardChange,
  LumaChatCards,
  LumaChatFile,
  LumaExchange,
  LumaGroup,
  LumaGroupChange,
  LumaMadeFile,
  LumaLimitWait,
  LumaPeek,
  LumaStoppedTimers,
  LumaUsage
} from '../../../../shared/luma/views'
import type { LumaFace } from '../../../../shared/luma/faces'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useLumaFeed, type LumaFeedState } from './luma-feed'

export const LUMA_HOME = botHostTarget(LOCAL_EXECUTION_HOST_ID)

export const call = <T>(method: string, params?: object, target = LUMA_HOME): Promise<T> =>
  callRuntimeRpc<T>(target, method, params)

export const useLumaJobFeed = (
  target: RuntimeClientTarget,
  sessionId: string
): LumaFeedState<{ jobs: LumaJob[] }> => useLumaFeed(target, 'luma.jobs.subscribe', { sessionId })

export const useLumaStatus = (
  target: RuntimeClientTarget,
  sessionId: string
): LumaFeedState<LumaStatus> => useLumaFeed(target, 'luma.status.subscribe', { sessionId })

/** Every chat whose account ran out and that goes on by itself. */
export const useLumaLimitWaits = (): LumaFeedState<{ waits: LumaLimitWait[] }> =>
  useLumaFeed(LUMA_HOME, 'luma.limits.subscribe', NOTHING)
export const readLimitWaits = (): Promise<LumaLimitWait[]> =>
  call<{ waits: LumaLimitWait[] }>('luma.limits.list').then(({ waits }) => waits)
export const readStoppedTimers = (): Promise<LumaStoppedTimers> =>
  call<{ stopped: LumaStoppedTimers }>('luma.timers.stopped').then(({ stopped }) => stopped)

/** Whom this chat's Bot asked, and what they said. */
export const useLumaExchanges = (
  target: RuntimeClientTarget,
  sessionId: string
): LumaFeedState<{ exchanges: LumaExchange[] }> => useLumaFeed(target, 'luma.exchanges.subscribe', { sessionId })

/** What was pressed on this chat's cards, and what its questions were answered with. */
export const useLumaCardFeed = (target: RuntimeClientTarget, sessionId: string): LumaFeedState<LumaChatCards> =>
  useLumaFeed(target, 'luma.cards.subscribe', { sessionId })
export const changeLumaCard = (change: LumaCardChange): Promise<{ done: boolean; now: LumaChatCards }> =>
  call('luma.cards.change', change)

/** What this chat's Bot made for the owner here: the records 「今天」 and the page of everything made read too. */
export const useLumaChatFiles = (target: RuntimeClientTarget, sessionId: string): LumaFeedState<{ files: LumaChatFile[] }> =>
  useLumaFeed(target, 'luma.files.subscribe', { sessionId })

export const lumaJobs = {
  add: (target: RuntimeClientTarget, jobId: string, text: string) =>
    call<{ job: LumaJob }>('luma.jobs.add', { jobId, text }, target).then(({ job }) => job),
  stop: (target: RuntimeClientTarget, jobId: string) =>
    call<{ job: LumaJob }>('luma.jobs.stop', { jobId }, target),
  retry: (target: RuntimeClientTarget, jobId: string) =>
    call<{ job: LumaJob }>('luma.jobs.retry', { jobId }, target),
  answer: (target: RuntimeClientTarget, sessionId: string, questionId: string, optionId: string) =>
    call('luma.question.answer', { sessionId, questionId, optionId }, target)
}

export const listMadeFiles = (): Promise<LumaMadeFile[]> =>
  call<{ files: LumaMadeFile[] }>('luma.files.made').then(({ files }) => files)

export const peekMadeFile = (path: string): Promise<LumaPeek | null> =>
  call<{ peek: LumaPeek | null }>('luma.files.peek', { path }).then(({ peek }) => peek)

/** The program Windows opens such a file with, by its own name; null when there is none. */
export const programFor = (path: string): Promise<string | null> =>
  call<{ name: string | null }>('luma.files.program', { path }).then(({ name }) => name)
/** Windows' own list of programs, for the owner to pick from. */
export const pickProgramFor = (path: string): Promise<unknown> => call('luma.files.pick-program', { path })

let listing: Promise<unknown> | null = null
/** Only files on the list of everything made may be looked into, and one just handed over in a chat is not on it until
 *  the list is read again. */
export async function peekChatFile(path: string): Promise<LumaPeek | null> {
  const peek = await peekMadeFile(path)
  if (peek) {
    return peek
  }
  listing ??= listMadeFiles().finally(() => {
    listing = null
  })
  await listing
  return peekMadeFile(path)
}

/** `since`: when each Bot's chat was last looked at, by Bot id. */
export const readUnread = (since: Record<string, number>): Promise<Record<string, number>> =>
  call<{ counts: Record<string, number> }>('luma.unread.read', { since }).then(({ counts }) => counts)

export const lumaGroupCalls = {
  list: () => call<{ groups: LumaGroup[] }>('luma.groups.list').then(({ groups }) => groups),
  change: (change: LumaGroupChange) =>
    call<{ groups: LumaGroup[] }>('luma.groups.change', change).then(({ groups }) => groups)
}

export const lumaUsageCalls = {
  read: () => call<LumaUsage>('luma.usage.read'),
  balance: () => call<LumaBalance>('luma.usage.balance')
}

/** Where files a reply only names are, by the names as given. */
export const findLumaFiles = (botId: string, names: readonly string[]): Promise<Record<string, string>> =>
  call<{ paths: Record<string, string> }>('luma.files.find', { botId, names }).then(({ paths }) => paths)

/** A program one of the owner's Bots made: whether its card may open it, and the owner's press. */
export const lumaPrograms = {
  check: (botId: string, path: string) => call<{ can: boolean }>('luma.program.check', { botId, path }).then(({ can }) => can),
  open: (botId: string, path: string) => call('luma.program.open', { botId, path })
}

/** The owner's own words, sent on to another Bot's chat in their name. */
export const referToBot = (botId: string, text: string): Promise<{ sessionId: string }> =>
  call('luma.refer', { botId, text })

export const readBotCard = (botId: string): Promise<LumaBotCard> => call<LumaBotCard>('luma.bot.card', { botId })
/** One line of its memory, by the whole line. */
export const forgetLine = (botId: string, line: string): Promise<unknown> =>
  call('bots.memory.forget', { botId, fact: line })

export const saveLumaDuty = (botId: string, duty: string): Promise<unknown> =>
  call('luma.bot.duty', { botId, duty })

export const readLumaAbout = (): Promise<LumaAbout> => call<LumaAbout>('luma.about.read')

/** The key goes in and never comes back; only whether one is there. */
/** A key was put in somewhere: whoever asked before asks again. */
export const KEYS_CHANGED = 'luma:keys-changed'
const told = ({ keys }: { keys: LumaKey[] }): LumaKey[] => {
  window.dispatchEvent(new Event(KEYS_CHANGED))
  return keys
}
export const lumaKeys = {
  claude: (action: ClaudeAction) =>
    callRuntimeRpc<{ keys: LumaKey[] }>(LUMA_HOME, 'luma.keys.set', { provider: 'claude', action },
      { responseTimeoutMs: action === 'login' ? 1800000 : 60000 }).then(told),
  list: () => call<{ keys: LumaKey[] }>('luma.keys.list').then(({ keys }) => keys),
  set: (provider: LumaKey['provider'], key: string) =>
    call<{ keys: LumaKey[] }>('luma.keys.set', { provider, key }).then(told),
  /** Tries it with the provider first, and saves it only when it is taken. */
  link: (provider: LumaKey['provider'], key: string) =>
    call<{ keys: LumaKey[] }>('luma.keys.set', { provider, key, check: true }).then(told)
}

const toldServices = ({ services }: { services: LumaModelService[] }): LumaModelService[] => {
  window.dispatchEvent(new Event(KEYS_CHANGED))
  return services
}

export const lumaServices = {
  list: () => call<{ services: LumaModelService[] }>('luma.services.list').then(({ services }) => services),
  probe: (input: { id?: string; baseUrl: string; key?: string }) =>
    call<{ models: LumaModelServiceModel[] }>('luma.services.probe', input).then(({ models }) => models),
  save: (input: {
    id?: string
    preset?: 'siliconflow' | 'zhipu' | 'kimi' | 'qwen' | 'custom'
    name: string
    baseUrl: string
    key?: string
    models: LumaModelServiceModel[]
  }) => call<{ services: LumaModelService[] }>('luma.services.save', input).then(toldServices),
  remove: (id: string) =>
    call<{ services: LumaModelService[] }>('luma.services.remove', { id }).then(toldServices)
}

const NOTHING = {}
export const useLumaFaces = (): LumaFeedState<{ faces: Record<string, LumaFace> }> =>
  useLumaFeed(LUMA_HOME, 'luma.faces.subscribe', NOTHING)

export const lumaFaces = {
  /** The next free one, for a Bot whose picture was one Luma used to come with. */
  give: (botId: string) => call('luma.faces.give', { botId }),
  /** `null`: the owner's own picture stands for it. */
  set: (botId: string, face: LumaFace | null) => call('luma.faces.set', { botId, face })
}

export const lumaBackups = {
  list: () => call<{ backups: LumaBackup[] }>('luma.backup.list').then(({ backups }) => backups),
  run: () => call<{ backup: LumaBackup | null }>('luma.backup.run'),
  restore: (id: string) => call('luma.backup.restore', { id })
}
