// What Luma's background work shows its interface: every `luma.*` runtime method's params and results.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { FACE_COLORS, FACE_WHO } from './faces'
import type { LumaLimit } from './views'

export const LUMA_BRIEF_CHARS = 20

/** Whose record this is. Everything is the owner's until other people can use their Bots. */
export const LUMA_OWNER = 'owner'

/** One thing a Bot is doing for the owner. It keeps its id across changes, retries and restarts. */
export type LumaJobState = 'working' | 'stopping' | 'stopped' | 'needs-you' | 'done' | 'failed'

export type LumaRequirement = {
  id: string
  text: string
  at: number
  by: 'owner' | 'bot'
  /** `card`: the owner wrote it on the job's card, so the chat itself has no line for it. */
  via: 'card' | 'chat'
}

export type LumaFile = {
  id: string
  person: string
  name: string
  kind: 'document' | 'sheet' | 'image' | 'video' | 'audio' | 'archive' | 'page' | 'code' | 'other'
  path: string
  size: number | null
  /** False once the file is no longer at `path`. */
  exists: boolean
  at: number
  botId: string | null
  sessionId: string
  jobId: string | null
  /** 1 for a first delivery, 2 for its first revision, … */
  version: number
  /** Why this was saved beside the original instead of over it. */
  note?: string
}

export type LumaQuestion = {
  id: string
  /** The chat whose agent waits, which `luma.question.answer` names. */
  sessionId: string
  jobId: string | null
  kind: 'approval' | 'question'
  text: string
  detail: string | null
  /** At most two, the recommended one first. */
  options: { id: string; label: string; recommended: boolean }[]
}

export type LumaJob = {
  id: string
  person: string
  /** The owner's chat this was asked in. */
  sessionId: string
  botId: string | null
  title: string
  /** What is wanted now, for the owner to read, at most 20 characters. */
  brief: string | null
  /** What it is doing now, in plain words, at most 15 characters. */
  doing: string
  state: LumaJobState
  /** What counts now, newest first; anything an update voided is already gone. */
  requirements: LumaRequirement[]
  /** Why it failed or stopped waiting, in one plain sentence. */
  reason: string | null
  /** When a used-up limit resets; null when unknown or not limited. */
  resetsAt: number | null
  question: LumaQuestion | null
  summary: string | null
  files: LumaFile[]
  startedAt: number
  changedAt: number
  canAdd: boolean
  canStop: boolean
  canRetry: boolean
}

/** One chat's background as a single sentence. */
export type LumaStatus = {
  sessionId: string
  state: 'idle' | 'thinking' | 'working' | 'stopping' | 'needs-you' | 'limited' | 'offline' | 'failed'
  text: string
  resetsAt: number | null
  /** The account ran out: what becomes of the work. */
  limit: LumaLimit | null
  question: LumaQuestion | null
  jobIds: string[]
}

export type LumaSavedCopy = {
  id: string
  at: number
  path: string
  /** What the change was about to do to the file. */
  change: 'edit' | 'create' | 'delete' | 'restore'
  sessionId: string | null
  jobId: string | null
  /** False when the file had no earlier content or was too large to keep. */
  restorable: boolean
  reason?: string
}

export type LumaBackup = { id: string; at: number; bytes: number; files: number; reason: 'auto' | 'manual' | 'before-restore' }

export type LumaAbout = {
  version: string
  dataFolder: string
  logsFolder: string
  /** The Bot that knows every other one; null before the first is made. */
  mainBotId: string | null
  /** The Bot that makes and changes others; null when the owner deleted it. */
  makerBotId: string | null
}

/** Whether a paid account's key is in place. The key itself never leaves the backend. */
const claudeActions = ['login','logout','account','key'] as const
export type ClaudeAction = typeof claudeActions[number]
export type LumaKey = { mode?: 'account'|'key'; loggedIn?:boolean; provider: 'deepseek' | 'claude'; saved: boolean }

/** A page the left column can hold beside Bots. */
export type LumaPage = {
  id: string
  name: string
  /** A lucide icon name, or an image path. */
  icon: string
  open: { kind: 'view'; view: string } | { kind: 'url'; url: string }
  /** Runtime methods the page reads, so its access is known before it opens. */
  methods: string[]
}

const id = () => z.string().min(1).max(200)
const text = (max: number) => z.string().trim().min(1).max(max)

export const LumaChat = lazyZodSchema(() => z.object({ sessionId: id() }))
export const LumaJobRef = lazyZodSchema(() => z.object({ jobId: id() }))
export const LumaJobAdd = lazyZodSchema(() =>
  z.object({
    jobId: id(),
    text: text(4_000),
    /** Requirements this one voids; `all` keeps only the new one. */
    replaces: z.union([z.literal('all'), z.array(id()).max(50)]).optional(),
    brief: text(200).optional(),
    callerSessionId: id().optional()
  })
)
export const LumaJobStart = lazyZodSchema(() =>
  z.object({
    callerSessionId: id(),
    title: text(60),
    task: text(20_000),
    /** The same in a few words for the owner's eyes. */
    brief: text(200).optional(),
    /** The Bot asked goes on with the result itself, so it is woken instead of the owner being told directly. */
    back: z.boolean().optional(),
    /** Existing files the work will change. */
    files: z.array(z.string().min(1).max(1_000)).max(50).optional()
  })
)
export const LumaDeliver = lazyZodSchema(() =>
  z.object({
    callerSessionId: id(),
    summary: text(8_000),
    /** The requirements version the worker checked its work against. */
    revision: z.number().int().positive(),
    files: z
      .array(z.object({ path: z.string().min(1).max(1_000), replaces: z.string().min(1).max(1_000).optional() }))
      .max(50),
    checked: text(1_000)
  })
)
export const LumaFilesList = lazyZodSchema(() =>
  z.object({
    sessionId: id().optional(),
    botId: id().optional(),
    query: z.string().max(200).optional(),
    limit: z.number().int().min(1).max(500).optional()
  })
)
export const LumaQuestionAnswer = lazyZodSchema(() =>
  z.object({ sessionId: id(), questionId: id(), optionId: id() })
)
/** A Bot's search over what every Bot remembers. */
export const LumaRecall = lazyZodSchema(() => z.object({ callerSessionId: id(), query: text(300) }))
/** A Bot's one question to another. */
export const LumaAskBot = lazyZodSchema(() =>
  z.object({ callerSessionId: id(), bot: text(100), question: text(4_000) })
)
const words = () => z.string().trim().max(600).optional()
/** A Bot 全能王 proposes for the owner: creates a pending card until the owner clicks 「建立」. */
export const LumaBotMake = lazyZodSchema(() =>
  z.object({
    callerSessionId: id(),
    name: text(40),
    job: text(600),
    never: words(),
    voice: words(),
    wake: words(),
    why: z.enum(['asked', 'always', 'repeat', 'other']).optional(),
    kind: text(24).optional(),
    bot: text(40).optional()
  })
)
export const LumaBotShow = lazyZodSchema(() => z.object({ callerSessionId: id(), bot: text(40) }))
export const LumaBotEdit = lazyZodSchema(() =>
  z.object({
    callerSessionId: id(),
    bot: text(40),
    edit: z.object({ name: words(), job: words(), never: words(), voice: words(), wake: words() })
  })
)
export const LumaBotApply = lazyZodSchema(() => z.object({ callerSessionId: id() }))
/** The owner's own form: what the Bot is for, empty for anything. */
export const LumaBotDuty = lazyZodSchema(() => z.object({ botId: id(), duty: z.string().max(600) }))
export const LumaBotUndo = lazyZodSchema(() => z.object({ callerSessionId: id(), bot: text(40) }))
export const LumaFaceGive = lazyZodSchema(() => z.object({ botId: id() }))
export const LumaFaceSet = lazyZodSchema(() =>
  z.object({
    botId: id(),
    /** `null`: the owner's own picture stands for it. */
    face: z.object({ who: z.enum(FACE_WHO), color: z.number().int().min(0).max(FACE_COLORS - 1) }).nullable()
  })
)
/** The owner's press on "转给": their question goes to that Bot's own chat, in their name. */
export const LumaRefer = lazyZodSchema(() => z.object({ botId: id(), text: text(20_000) }))
export const LumaUndoList = lazyZodSchema(() =>
  z.object({ sessionId: id().optional(), jobId: id().optional(), path: z.string().max(1_000).optional(), limit: z.number().int().min(1).max(500).optional() })
)
export const LumaUndoRestore = lazyZodSchema(() =>
  z.object({
    /** One saved copy, or everything one job changed. */
    id: id().optional(),
    jobId: id().optional(),
    callerSessionId: id().optional()
  })
)
/** Files a reply names without saying where. */
export const LumaFilesFind = lazyZodSchema(() => z.object({ botId: id(), names: z.array(z.string().min(1).max(260)).min(1).max(20) }))
/** A program in a Bot's chat, for its card's button. */
export const LumaMadeProgram = lazyZodSchema(() => z.object({ botId: id(), path: z.string().min(1).max(1_000) }))
export const LumaKeySet = lazyZodSchema(() =>
  z.union([
    z.object({ provider: z.enum(['deepseek', 'claude']), key: z.string().min(1).max(500), check: z.boolean().optional() }).strict(),
    z.object({provider:z.literal('claude'),action:z.enum(claudeActions)}).strict()
  ])
)
export {
  LumaModelServiceProbe,
  LumaModelServiceRemove,
  LumaModelServiceSave,
  type LumaModelService,
  type LumaModelServiceModel
} from './model-service-contract'
export const LumaBackupRestore = lazyZodSchema(() => z.object({ id: id() }))
