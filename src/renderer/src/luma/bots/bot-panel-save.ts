// 资料栏自动保存队列：按 Bot 串行排队，永远绑定发起时的 botId，切 Bot、连点或关窗都不会存错、不会丢最后一次改动，失败可还原。
import { botRefKey } from '@/lib/bot-hosts'
import type { AgentChatPermissionMode } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import type { Bot, BotAgent } from '../../../../shared/bot-types'
import type { LumaFace } from '../../../../shared/luma/faces'
import type { LumaBotDraft } from './bot-actions'
import { formatLumaErrorWords } from './error-words'

export type BotPanelSnapshot = {
  bot: Bot
  purpose: string
}

export type BotPanelPatch = {
  name?: string
  purpose?: string
  picture?: Blob | null
  face?: LumaFace | null
  agent?: BotAgent
  model?: string | undefined
  effort?: string | undefined
  /** Set when model/agent/effort is being updated (since model/effort can legitimately be undefined = 自动). */
  launchChanged?: boolean
  permissionMode?: AgentChatPermissionMode
}

export type BotPanelSaveResult =
  | { ok: true; botId: string; snapshot: BotPanelSnapshot }
  | {
      ok: false
      botId: string
      error: string
      reverted: boolean
      superseded: boolean
      base: BotPanelSnapshot
    }

type FieldGroup = 'name' | 'purpose' | 'face' | 'model' | 'permissionMode'

/** Same launch-option merging rule as LumaBotForm: keeps any existing options on legacy Bots. */
export function launchForBot(
  bot: Bot,
  next: { agent: BotAgent | undefined; model: string | undefined; effort: string | undefined }
): Pick<LumaBotDraft, 'launch'> {
  const same = next.agent === bot.agent
  const { effort: had, ...others } = (same && bot.launch?.options) || {}
  if (same && next.model === bot.launch?.model && next.effort === had) {
    return {}
  }
  const options = { ...others, ...(next.effort ? { effort: next.effort } : {}) }
  return {
    launch: {
      ...(next.model ? { model: next.model } : {}),
      ...(Object.keys(options).length > 0 ? { options } : {})
    }
  }
}

function touchedGroups(patch: BotPanelPatch): FieldGroup[] {
  const groups: FieldGroup[] = []
  if (patch.name !== undefined) groups.push('name')
  if (patch.purpose !== undefined) groups.push('purpose')
  if (patch.picture !== undefined || patch.face !== undefined) groups.push('face')
  if (patch.agent !== undefined || patch.launchChanged) groups.push('model')
  if (patch.permissionMode !== undefined) groups.push('permissionMode')
  return groups
}

function applyCommitted(base: BotPanelSnapshot, draft: LumaBotDraft): BotPanelSnapshot {
  const nextBot: Bot = {
    ...base.bot,
    name: draft.name.trim(),
    ...(draft.agent ? { agent: draft.agent } : {}),
    ...(draft.launch ? { launch: draft.launch } : {}),
    ...(draft.permissionMode ? { permissionMode: draft.permissionMode } : {})
  }
  return {
    bot: nextBot,
    purpose: draft.purpose.trim()
  }
}

const sameLaunch = (a: Bot['launch'], b: Bot['launch']): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

const sameSnapshot = (a: BotPanelSnapshot, b: BotPanelSnapshot): boolean =>
  a.bot.id === b.bot.id &&
  a.bot.name === b.bot.name &&
  a.purpose === b.purpose &&
  a.bot.agent === b.bot.agent &&
  a.bot.permissionMode === b.bot.permissionMode &&
  sameLaunch(a.bot.launch, b.bot.launch)

type QueueEntry = {
  tail: Promise<void>
  inFlight: number
  latest: BotPanelSnapshot
  /** Snapshot that React handed in when the last committed edit was enqueued. */
  staleIncoming: BotPanelSnapshot | null
  gens: Record<FieldGroup, number>
}

export type SaveLumaBotFn = (bot: Bot, draft: LumaBotDraft, purpose: string) => Promise<void>

export function createBotPanelSaver(
  saveFn: SaveLumaBotFn,
  formatError: (error: unknown) => string = (error) => formatLumaErrorWords(error)
) {
  const queues = new Map<string, QueueEntry>()

  const enqueue = (
    snapshot: BotPanelSnapshot,
    patch: BotPanelPatch
  ): Promise<BotPanelSaveResult> => {
    const targetBotId = snapshot.bot.id
    if (patch.name !== undefined && !patch.name.trim()) {
      return Promise.resolve({
        ok: false,
        botId: targetBotId,
        error: '名称不能为空',
        reverted: true,
        superseded: false,
        base: snapshot
      })
    }

    const key = botRefKey(snapshot.bot)
    let entry = queues.get(key)
    if (!entry) {
      entry = {
        tail: Promise.resolve(),
        inFlight: 0,
        latest: snapshot,
        staleIncoming: null,
        gens: { name: 0, purpose: 0, face: 0, model: 0, permissionMode: 0 }
      }
      queues.set(key, entry)
    } else if (entry.inFlight === 0) {
      // Only adopt the incoming React snapshot when it is newer than the stale props from our last commit.
      if (!entry.staleIncoming || !sameSnapshot(snapshot, entry.staleIncoming)) {
        entry.latest = snapshot
        entry.staleIncoming = null
      }
    }

    const groups = touchedGroups(patch)
    const myGens: Partial<Record<FieldGroup, number>> = {}
    for (const group of groups) {
      entry.gens[group] += 1
      myGens[group] = entry.gens[group]
    }
    const startImmediately = entry.inFlight === 0
    entry.inFlight += 1

    const currentEntry = entry
    const run = async (): Promise<BotPanelSaveResult> => {
      const base = currentEntry.latest
      const nextAgent = patch.agent ?? base.bot.agent
      const nextModel = patch.launchChanged ? patch.model : base.bot.launch?.model
      const nextEffort = patch.launchChanged ? patch.effort : base.bot.launch?.options?.effort
      const draft: LumaBotDraft = {
        name: patch.name !== undefined ? patch.name.trim() : base.bot.name,
        purpose: patch.purpose !== undefined ? patch.purpose.trim() : base.purpose,
        picture: patch.picture ?? null,
        face: patch.face ?? null,
        ...(nextAgent ? { agent: nextAgent } : {}),
        ...(patch.permissionMode
          ? { permissionMode: patch.permissionMode }
          : base.bot.permissionMode
            ? { permissionMode: base.bot.permissionMode }
            : {}),
        ...launchForBot(base.bot, { agent: nextAgent, model: nextModel, effort: nextEffort })
      }
      try {
        await saveFn(base.bot, draft, base.purpose)
        const committed = applyCommitted(base, draft)
        currentEntry.staleIncoming = snapshot
        currentEntry.latest = committed
        return { ok: true, botId: targetBotId, snapshot: committed }
      } catch (error) {
        console.error('[luma] bot panel save failed', error)
        const superseded =
          groups.length > 0 && groups.every((group) => currentEntry.gens[group] !== myGens[group])
        return {
          ok: false,
          botId: targetBotId,
          error: formatError(error),
          reverted: !superseded,
          superseded,
          base: currentEntry.latest
        }
      } finally {
        currentEntry.inFlight -= 1
      }
    }

    // Start synchronously when idle so beforeunload/pagehide dispatches IPC before the window tears down.
    const resultPromise = startImmediately ? run() : currentEntry.tail.then(run, run)
    currentEntry.tail = resultPromise.then(
      () => undefined,
      () => undefined
    )
    return resultPromise
  }

  return { enqueue }
}

/** Pure controller helper for inline Esc/blur, window-close flush, and failure reporting (unit-tested directly). */
export function formatAwaySaveFailure(botName: string, error: string): string {
  return `「${botName}」保存失败：${error}`
}
