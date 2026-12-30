// Bots 全能王 proposes or made for the owner: the card in the chat reads from here.
// A Bot is ONLY actually created when the owner clicks 「建立」 in Lumako's window (acceptMade);
// clicking 「不建」 collapses the card to 「没建」 and for ongoing tasks tells 全能王 to handle it itself.
// Deleting a created Bot keeps a snapshot so 「恢复」 brings it back with its rules, skills, memory, files, and folder.
import { cp, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { botMemoryChange } from '../../shared/bot-memory-lines'
import type { Bot } from '../../shared/bot-types'
import type { LumaMade, LumaMadeStatus, LumaProposalWhy } from '../../shared/luma/book'
import { dutySoul } from '../../shared/luma/bot-duty'
import type { LumaFace } from '../../shared/luma/faces'
import { withoutOldLines } from '../../shared/luma/first-bots'
import { botFirstKickoff } from '../../shared/bots/bot-import'
import { runtimeBotChats } from '../bots/bot-chat-session'
import { botHomeFolder } from '../bots/bot-home'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { bookOf, freshId, moveBook, startRules } from './luma-book'
import { clearDeclinedKind, declineKind } from './luma-bot-offers'
import { lumaFacesOf, setFace } from './luma-faces'
import { FIRST_AGENT, firstBots } from './luma-first-bots'
import { ownersTurns } from './luma-journal'
import { privateStore } from './luma-private'
import { moveRepeats } from './luma-repeats'
import { saveSoul } from './luma-soul'
import { createLumaStore, LumaError, type LumaStore } from './luma-store'
import { moveTallies } from './luma-tally'
import { movePickedPlace } from './luma-workspace'

type Host = Pick<OrcaRuntimeService, 'bots'>
/** Saved right before a created Bot is deleted, so 「恢复」 can bring it back. */
type Kept = Pick<Bot, 'folder' | 'agent' | 'launch' | 'permissionMode'> & { name: string; soul: string; memory: string; face: LumaFace | null }
type PendingSpec = {
  wake?: string
  rules: string[]
  why: LumaProposalWhy
  kind: string
  existingBot?: string | null
  sessionId: string
}
type Made = {
  id: string
  /** Absent on older records created before the unified proposal card: treated as 'created'. */
  status?: LumaMadeStatus
  botId: string | null
  name: string
  job: string
  face?: LumaFace | null
  at: number
  pending?: PendingSpec
  kept?: Kept
}
let store: LumaStore<{ made: Made[] }> | null = null
export const madeBotsStore = (): LumaStore<{ made: Made[] }> => (store ??= createLumaStore<{ made: Made[] }>('made-bots', () => ({ made: [] })))
const KEPT = 200

const statusOf = (made: Made): LumaMadeStatus => made.status ?? 'created'

export async function noteProposal(input: {
  name: string
  job: string
  face: LumaFace | null
  wake?: string | undefined
  rules: string[]
  why: LumaProposalWhy
  kind: string
  existingBot?: string | null
  sessionId: string
}): Promise<string> {
  const id = freshId()
  await madeBotsStore().update((state) => {
    const entry: Made = {
      id,
      status: 'pending',
      botId: null,
      name: input.name,
      job: input.job,
      face: input.face,
      at: Date.now(),
      pending: {
        ...(input.wake ? { wake: input.wake } : {}),
        rules: input.rules,
        why: input.why,
        kind: input.kind,
        ...(input.existingBot ? { existingBot: input.existingBot } : {}),
        sessionId: input.sessionId
      }
    }
    state.made = [...state.made, entry].slice(-KEPT)
  })
  return id
}

/** Legacy helper kept for tests/compatibility: notes an already-created Bot. */
export async function noteMade(bot: Pick<Bot, 'id' | 'name'>, job: string): Promise<string> {
  const id = freshId()
  await madeBotsStore().update((state) => {
    state.made = [...state.made, { id, status: 'created' as const, botId: bot.id, name: bot.name, job, at: Date.now() }].slice(-KEPT)
  })
  return id
}

async function madeOf(id: string): Promise<Made> {
  const made = (await madeBotsStore().read()).made.find((entry) => entry.id === id)
  if (!made) {
    throw new LumaError('made_not_found', '卡片记录已失效，请重新创建。')
  }
  return made
}

const talkedWith = (bot: Bot): boolean => {
  try {
    return ownersTurns([bot], 0).length > 0
  } catch (error) {
    console.warn('[luma] whether a Bot was talked with is not known', error)
    return true
  }
}

export async function readMade(host: Host, id: string): Promise<LumaMade> {
  const made = await madeOf(id)
  const status = statusOf(made)
  const bots = host.bots.list()
  const bot = status === 'created' && made.botId ? (bots.find((entry) => entry.id === made.botId) ?? null) : null
  const faces = bot ? await lumaFacesOf(bots) : null
  const rules =
    status === 'pending'
      ? (made.pending?.rules ?? [])
      : made.botId
        ? (await bookOf(made.botId)).rules.map(({ text }) => text)
        : []
  return {
    id,
    status,
    botId: bot?.id ?? null,
    name: bot?.name ?? made.kept?.name ?? made.name,
    job: made.job,
    face: (bot && faces ? faces[bot.id] : null) ?? made.face ?? made.kept?.face ?? null,
    rules,
    talked: bot ? talkedWith(bot) : false,
    kept: status === 'created' && !bot && made.kept !== undefined
  }
}

const read = (folder: string, name: string): Promise<string> => readFile(join(folder, name), 'utf8').catch(() => '')

async function snapshotInto(host: Host, bot: Bot, match: (entry: Made) => boolean): Promise<void> {
  const folder = botHomeFolder(bot)
  const [soul, memory, faces] = await Promise.all([read(folder, 'SOUL.md'), read(folder, 'MEMORY.md'), lumaFacesOf(host.bots.list())])
  const { name, agent, launch, permissionMode } = bot
  await madeBotsStore().update((state) => {
    for (const entry of state.made) {
      if (match(entry)) {
        entry.kept = { name, folder: bot.folder, agent, ...(launch ? { launch } : {}), ...(permissionMode ? { permissionMode } : {}), soul, memory, face: faces[bot.id] ?? entry.face ?? null }
      }
    }
  })
}

/** Before it is deleted: what bringing it back needs, by card id. */
export async function keepMade(host: Host, id: string): Promise<void> {
  const { botId } = await madeOf(id)
  if (!botId) {
    return
  }
  const bot = host.bots.list().find((entry) => entry.id === botId)
  if (!bot) {
    return
  }
  await snapshotInto(host, bot, (entry) => entry.id === id)
}

/** Before a Bot is deleted from the sidebar/panel: keeps a snapshot on any card referencing it so 「已删除 · 恢复」 works. */
export async function keepMadeByBotId(host: Host, botId: string): Promise<void> {
  const bot = host.bots.list().find((entry) => entry.id === botId)
  if (!bot) {
    return
  }
  const hasRef = (await madeBotsStore().read()).made.some((entry) => statusOf(entry) === 'created' && entry.botId === botId)
  if (!hasRef) {
    return
  }
  await snapshotInto(host, bot, (entry) => statusOf(entry) === 'created' && entry.botId === botId)
}

let settling: Promise<unknown> = Promise.resolve()
const serialize = <T>(work: () => Promise<T>): Promise<T> => {
  const run = settling.then(work)
  settling = run.catch(() => undefined)
  return run
}

/** Owner clicked 「建立」 in Lumako's window: actually creates the Bot, asking as far as the settings say, and writes its rules. */
export function acceptMade(runtime: OrcaRuntimeService, id: string, agent?: Bot['agent']): Promise<LumaMade> {
  return serialize(async () => {
    const made = await madeOf(id)
    const status = statusOf(made)
    if (status === 'created') {
      return readMade(runtime, id)
    }
    if (status === 'declined') {
      throw new LumaError('already_declined', '已取消创建此 Bot。')
    }
    if (runtime.bots.list().some((entry) => entry.name.toLowerCase() === made.name.toLowerCase())) {
      throw new LumaError('name_taken', `名称「${made.name}」已被使用，请更换名称。`)
    }
    const spec = made.pending
    const bot = await runtime.bots.create({
      name: made.name,
      agent: process.env.LUMA_MODE === 'public' && agent ? agent : FIRST_AGENT,
      seed: { purpose: made.job }
    })
    await startRules(bot.id, spec?.rules ?? [])
    await saveSoul(bot, dutySoul(bot.name, { job: made.job, ...(spec?.wake ? { wake: spec.wake } : {}) }))
    if (made.face) {
      await setFace(bot.id, made.face)
    }
    if (spec?.kind) {
      await clearDeclinedKind(spec.kind)
    }
    await madeBotsStore().update((state) => {
      const entry = state.made.find((one) => one.id === id)
      if (entry) {
        entry.status = 'created'
        entry.botId = bot.id
        delete entry.pending
      }
    })
    // As from the window for a new Bot: it says hello itself.
    void Promise.resolve()
      .then(() => runtimeBotChats(runtime).sendToChat(bot.id, 'owner', botFirstKickoff(bot), 'bot-created'))
      .catch((error: unknown) => console.warn('[luma] a new Bot said no hello', error))
    return readMade(runtime, id)
  })
}

/** Owner clicked 「不建」: collapses card to 「没建」. For ongoing/repeat/other proposals, records declined kind and wakes 全能王 to handle it itself; for explicit requests, stops silently. */
export function declineMade(runtime: OrcaRuntimeService, id: string): Promise<LumaMade> {
  return serialize(async () => {
    const made = await madeOf(id)
    const status = statusOf(made)
    if (status === 'declined') {
      return readMade(runtime, id)
    }
    if (status === 'created') {
      throw new LumaError('already_created', '该 Bot 已创建。')
    }
    const spec = made.pending
    await madeBotsStore().update((state) => {
      const entry = state.made.find((one) => one.id === id)
      if (entry) {
        entry.status = 'declined'
        delete entry.pending
      }
    })
    if (spec && spec.why !== 'asked') {
      const existing = spec.existingBot
      const note = existing
        ? `[主人不要另建，放进「${existing}」。把刚才那件事用 orca luma ask '${existing}' 告诉它，以后这类也一样，不再问。]`
        : `[主人不要专门建（${spec.kind}）。把刚才那件事直接做了，以后这类都你来，不再提建 Bot。]`
      await declineKind(spec.kind, spec.sessionId, note)
      const { helper } = await firstBots(runtime.bots.list())
      if (helper) {
        const line = existing ? `不建新的，放进「${existing}」就行` : '不建了，你直接帮我做就行'
        await runtimeBotChats(runtime).sendToChat(helper, 'owner', line)
      }
    }
    return readMade(runtime, id)
  })
}

/** Orca's own record of a Bot, and what is written anew for it, stay as the new one has them. */
const LEFT = /^(\.|bot\.json$|soul\.md$|memory\.md$|skills$)/i

/** The same Bot again, with its rules, skills, memory and files. It is as free as it was. */
export function bringBack(host: Host, id: string): Promise<LumaMade> {
  return serialize(() => bringOnce(host, id))
}

async function bringOnce(host: Host, id: string): Promise<LumaMade> {
  const made = await madeOf(id)
  if (made.botId && host.bots.list().some((entry) => entry.id === made.botId)) {
    return readMade(host, id)
  }
  const { kept } = made
  if (!kept) {
    throw new LumaError('nothing_kept', `「${made.name}」已在其他位置删除，无法恢复。请重新创建。`)
  }
  const bot = await host.bots.create({
    name: kept.name,
    agent: kept.agent,
    ...(kept.launch ? { launch: kept.launch } : {}),
    // One kept before this was written down starts with the narrowest.
    permissionMode: kept.permissionMode ?? 'ask',
    seed: { purpose: made.job }
  })
  await saveSoul(bot, withoutOldLines(kept.soul) || dutySoul(bot.name, { job: made.job }))
  if (made.botId) {
    await moveBook(made.botId, bot.id)
    await moveTallies(made.botId, bot.id)
    await movePickedPlace(made.botId, bot.id)
    await moveRepeats(made.botId, bot.id)
    // What was told to it alone must stay so under its new id.
    await privateStore().update((state) => {
      for (const entry of [...state.said, ...state.copies]) {
        if (entry.botId === made.botId) {
          entry.botId = bot.id
        }
      }
    })
  }
  await madeBotsStore().update((state) => {
    const entry = state.made.find((one) => one.id === id)
    if (entry) {
      entry.status = 'created'
      entry.botId = bot.id
      delete entry.kept
    }
  })
  if (kept.face) {
    await setFace(bot.id, kept.face)
  }
  const [from, to] = [botHomeFolder({ folder: kept.folder }), botHomeFolder(bot)]
  if (kept.memory.trim()) {
    await host.bots.memory.change(bot.id, to, { kind: 'owner' }, (file) => botMemoryChange(file, kept.memory))
  }
  for (const name of (await readdir(from).catch(() => [] as string[])).filter((entry) => !LEFT.test(entry))) {
    await cp(join(from, name), join(to, name), { recursive: true, force: false }).catch((error: unknown) =>
      console.warn('[luma] a file of a Bot brought back was not copied', error)
    )
  }
  return readMade(host, id)
}
