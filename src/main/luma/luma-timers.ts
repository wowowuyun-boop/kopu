// Timed work on Orca's own scheduler, the way Lumako's owner expects it: one at a time, made up for once, told when
// missed, stopped after failing three times, and heard of with the window closed.
import type { Automation, AutomationBotTarget } from '../../shared/automations/automation-definition'
import { isFinalAutomationRunStatus, type AutomationRun, type ReadonlyAutomationRun } from '../../shared/automations/history/automation-run'
import { hasAutomationSchedule } from '../../shared/automation-event-triggers'
import { waitRunsAt } from '../../shared/automation-once'
import type { Bot } from '../../shared/bot-types'
import { clock, hour } from '../../shared/luma/clock-words'
import {
  aboutWhat,
  failedInARow,
  FAILS_TO_STOP,
  isReminder,
  LATE_MS,
  REMINDER_GRACE_MINUTES,
  TIMER_LINE,
  timerWhy,
  wasStopped,
  WORK_GRACE_MINUTES
} from '../../shared/luma/timer-words'
import { runtimeBotChats } from '../bots/bot-chat-session'
import { writeInChatThrough } from '../bots/bot-chat-status-line'
import { automationHome } from '../bots/bot-conversation-acts-for'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { limitOf, waitsForLimit } from './luma-limits'
import { createLumaStore, LumaError, type LumaStore } from './luma-store'
import { tellOwner } from './luma-tell'

type TimersState = {
  /** Stopped by Lumako itself after failing over and over. */
  stopped: Record<string, { at: number; why: string }>
  /** Failures before this no longer count: the owner changed it or switched it on again. */
  since: Record<string, number>
  /** What the owner was already told once beside the clock. */
  told: string[]
}
let store: LumaStore<TimersState> | null = null
export const timersStore = (): LumaStore<TimersState> =>
  (store ??= createLumaStore<TimersState>('timers', () => ({ stopped: {}, since: {}, told: [] })))

/** True the first time only. */
export const tellOnce = (what: string): Promise<boolean> =>
  timersStore().update((state) => {
    const first = !state.told.includes(what)
    if (first) {
      state.told.push(what)
    }
    return first
  })

/** What a new one gets unless the Bot said otherwise: the Bot's own chat, and how late still counts. */
export function lumaTimerDefaults<
  T extends { name: string; prompt: string; bot?: AutomationBotTarget; missedRunGraceMinutes?: number }
>(input: T, chosen: { runsIn: boolean }): T {
  if (!process.env.LUMA_ROOT || !input.bot) {
    return input
  }
  const { bot } = input
  const home = !chosen.runsIn && bot.runsIn === 'new' && !bot.agentSetup
  return {
    ...input,
    bot: home ? { ...bot, runsIn: 'chat', resultsTo: 'chat' } : bot,
    missedRunGraceMinutes: input.missedRunGraceMinutes ?? (isReminder(input) ? REMINDER_GRACE_MINUTES : WORK_GRACE_MINUTES)
  }
}

/** The owner, or a Bot for them, changed it: what went wrong before is over. */
export async function noteTimerChanged(id: string, updates: { enabled?: boolean } & object): Promise<void> {
  if (updates.enabled === false) {
    return
  }
  await timersStore().update((state) => {
    delete state.stopped[id]
    state.since[id] = Date.now()
  })
}

export async function forgetTimer(id: string): Promise<void> {
  await timersStore().update((state) => {
    delete state.stopped[id]
    delete state.since[id]
  })
}

export const stoppedTimers = async (): Promise<TimersState['stopped']> => (await timersStore().read()).stopped

export const isGoing = (runs: readonly Pick<ReadonlyAutomationRun, 'status'>[]): boolean =>
  runs.some(({ status }) => !isFinalAutomationRunStatus(status))

/** The chat it runs in, when that is one there already. */
const chatOf = (automation: Pick<Automation, 'bot'>, bot: Bot | undefined): string | null =>
  automation.bot?.runsIn === 'chat' ? (automation.bot.chat?.sessionId ?? bot?.chatSessionId ?? null) : null

export type TimerGate = 'go' | 'later' | 'skip' | 'said'
export type LumaTimers = {
  /** Asked once its time has come, before anything starts. `later`: asked again next tick, still due. */
  gate: (automation: Automation, dueAt: number, runs: readonly ReadonlyAutomationRun[]) => Promise<TimerGate>
  missed: (automation: Automation, dueAt: number) => Promise<void>
  ended: (run: AutomationRun) => Promise<void>
}

export function runtimeLumaTimers(runtime: OrcaRuntimeService): LumaTimers {
  const botOf = (automation: Pick<Automation, 'bot'>): Bot | undefined =>
    runtime.bots.list().find(({ id }) => id === automation.bot?.botId)
  const chats = runtimeBotChats(runtime)
  /** In the Bot's chat, counted as unread; and beside the clock when no window is there to show it. */
  const say = async (automation: Automation, text: string, id: string): Promise<void> => {
    const bot = botOf(automation)
    if (!bot) {
      return
    }
    await runtime.ensureStructuredAgentSessionHost()
    const host = getStructuredAgentSessionHost()
    const sessionId = chatOf(automation, bot) ?? (await chats.ensure(bot.id, automationHome(runtime, bot, automation.bot)))
    if (host) {
      await writeInChatThrough(host, sessionId, { kind: 'status', text }, `${TIMER_LINE}:`, id)
    }
    tellOwner(bot, text)
  }
  const timers = createLumaTimers({
    list: () => runtime.listAutomations(),
    runsOf: (id) => runtime.listAutomationRuns(id),
    botOf,
    waiting: (automation) => {
      const sessionId = chatOf(automation, botOf(automation))
      return sessionId !== null && waitsForLimit(limitOf(sessionId))
    },
    say,
    tell: tellOwner,
    stop: async (id) => {
      await runtime.updateAutomation(id, { enabled: false })
    }
  })
  return {
    ...timers,
    // The run is over and saved whether or not the owner could be told.
    ended: (run) => timers.ended(run).catch((error: unknown) => console.warn('[luma] the end of a timed run was not told', error))
  }
}

export type LumaTimersDeps = {
  list: () => readonly Automation[]
  runsOf: (id: string) => readonly ReadonlyAutomationRun[]
  botOf: (automation: Pick<Automation, 'bot'>) => Bot | undefined
  /** Its chat waits for an account to come back; more words there would end that wait. */
  waiting: (automation: Automation) => boolean
  say: (automation: Automation, text: string, id: string) => Promise<void>
  tell: (bot: Bot, text: string) => void
  stop: (id: string) => Promise<void>
}

export function createLumaTimers(deps: LumaTimersDeps): LumaTimers {
  const { list, runsOf, botOf, waiting, say, tell, stop } = deps
  return {
    gate: async (automation, dueAt, runs) => {
      if (isGoing(runs)) {
        return 'skip'
      }
      if (!waiting(automation)) {
        return 'go'
      }
      if (!isReminder(automation)) {
        return 'later'
      }
      // A reminder that waits for an account is no reminder: the owner hears it from Lumako itself.
      const late = Date.now() - dueAt > LATE_MS ? `原定 ${hour(dueAt)} 执行。` : ''
      await say(automation, `定时提醒：${aboutWhat(automation.name)}。${late}`, `due:${automation.id}:${dueAt}`)
      return 'said'
    },
    missed: async (automation, dueAt) => {
      const what = isReminder(automation) ? `「${automation.name}」的提醒` : `「${automation.name}」`
      await say(automation, `${clock(dueAt).replace('今晚', '今天')} ${what}因电脑或 Kopu 未运行而错过，已超过补执行时限。`, `missed:${automation.id}:${dueAt}`)
    },
    ended: async (run) => {
      const automation = list().find(({ id }) => id === run.automationId)
      const bot = automation && botOf(automation)
      if (!automation || !bot || wasStopped(run)) {
        return
      }
      if (run.status === 'completed') {
        const said = run.outputSnapshot?.content.trim()
        if (said) {
          tell(bot, said)
        }
        return
      }
      if (run.status !== 'dispatch_failed') {
        return
      }
      const why = timerWhy(run) ?? '执行中断'
      const { since } = await timersStore().read()
      if (hasAutomationSchedule(automation) && !automation.once && automation.enabled && failedInARow(runsOf(automation.id), since[automation.id])) {
        await stop(automation.id)
        await timersStore().update((state) => {
          state.stopped[automation.id] = { at: Date.now(), why }
        })
        await say(automation, `「${automation.name}」连续 ${FAILS_TO_STOP} 次执行失败（${why}），已停止以避免继续计费。请解决问题后在「定时任务」中重新启用。`, `stopped:${run.id}`)
        return
      }
      if (isReminder(automation) && run.trigger !== 'manual') {
        await say(automation, `定时提醒：${aboutWhat(automation.name)}。提醒失败，${why}。`, `due:${automation.id}:${run.scheduledFor}`)
        return
      }
      tell(bot, `「${automation.name}」执行失败：${why}。`)
    }
  }
}

/** Why it cannot be done right now; null when it can. */
export function refuseRunNow(runtime: OrcaRuntimeService, id: string): void {
  const automation = runtime.listAutomations().find((entry) => entry.id === id)
  if (!process.env.LUMA_ROOT || !automation) {
    return
  }
  if (isGoing(runtime.listAutomationRuns(id))) {
    throw new LumaError('timer_going', '任务正在执行，请完成后重试。')
  }
  const bot = runtime.bots.list().find((entry) => entry.id === automation.bot?.botId)
  const sessionId = chatOf(automation, bot)
  if (sessionId && waitsForLimit(limitOf(sessionId))) {
    throw new LumaError('timer_waits', `${bot?.name ?? 'Bot'}的额度已用完，请在额度恢复后重试。`)
  }
}

export type TimerAhead = { what: string; who: string; at: number }

/** What is still to come by the clock, soonest first: what would not be done with Lumako gone. */
export function timersAhead(runtime: Pick<OrcaRuntimeService, 'listAutomations' | 'listAutomationRuns' | 'bots'>): TimerAhead[] {
  const names = new Map(runtime.bots.list().map(({ id, name }) => [id, name]))
  return runtime
    .listAutomations()
    .flatMap((automation): TimerAhead[] => {
      const who = automation.bot && names.get(automation.bot.botId)
      const at = automation.once ? waitRunsAt(automation) : hasAutomationSchedule(automation) ? automation.nextRunAt : undefined
      return automation.enabled && who && at !== undefined ? [{ what: automation.name, who, at }] : []
    })
    .toSorted((a, b) => a.at - b.at)
}
