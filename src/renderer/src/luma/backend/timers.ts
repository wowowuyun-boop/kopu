// 定时的事：Bot 用上游的定时功能建的，这里列出来、开关、改时间、现在做一次、删掉。
import { useCallback, useEffect, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { Automation } from '../../../../shared/automations/automation-definition'
import { isFinalAutomationRunStatus, type AutomationRun } from '../../../../shared/automations/history/automation-run'
import { hasAutomationSchedule } from '../../../../shared/automation-event-triggers'
import { waitRunsAt } from '../../../../shared/automation-once'
import { buildAutomationRrule } from '../../../../shared/automations/scheduling/automation-schedule-occurrences'
import { describeAutomationSchedule } from '../../../../shared/automations/scheduling/automation-schedules'
import { clock, goesOnWords, hour } from '../../../../shared/luma/clock-words'
import { LATE_MS, timerWhy } from '../../../../shared/luma/timer-words'
import type { LumaLimitWait, LumaStoppedTimers } from '../../../../shared/luma/views'
import { lumaError } from '../bots/bot-actions'
import { LUMA_HOME, readLimitWaits, readStoppedTimers } from './luma-calls'

export type LumaTimer = {
  id: string
  name: string
  botId: string | null
  /** `每天 9:00` */
  when: string
  next: string | null
  /** Next scheduled run timestamp (ms), used by 「今天 › 接下来」 to sort and format 今天/明天/周几. */
  nextAt: number | null
  last: string | null
  /** The last one did not get done, so its line stands out. */
  failed: boolean
  on: boolean
  /** Runs once and is gone. */
  once: boolean
  /** At it now, so not to be started again. */
  going: boolean
  /** Lumako stopped it by itself, and why. */
  stopped: string | null
  /** What the editor starts from. */
  time: LumaTimerTime
}

export type LumaTimerTime =
  | { kind: 'once'; at: number }
  | { kind: 'daily' | 'weekdays'; hour: number; minute: number }
  | { kind: 'weekly'; hour: number; minute: number; day: number }

/** A change made in a chat shows here without anyone asking. */
const AGAIN_MS = 10_000
export const DAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

const call = <T>(method: string, params?: object): Promise<T> => callRuntimeRpc<T>(LUMA_HOME, method, params)
const hm = (hour: number, minute: number): string => `${hour}:${String(minute).padStart(2, '0')}`

export function scheduleWords(rrule: string): string {
  const schedule = describeAutomationSchedule(rrule)
  switch (schedule.kind) {
    case 'hourly':
      return schedule.minute === 0 ? '每小时整点' : `每小时的第 ${schedule.minute} 分`
    case 'daily':
      return `每天 ${hm(schedule.hour, schedule.minute)}`
    case 'weekdays':
      return `周一到周五 ${hm(schedule.hour, schedule.minute)}`
    case 'weekly':
      return `每${DAYS[schedule.dayOfWeek]} ${hm(schedule.hour, schedule.minute)}`
    case 'custom':
      return '自定义时间'
    case 'invalid':
      return '时间设置有误，不会自动开始'
  }
}

function whenOf(automation: Automation): string {
  if (automation.once) {
    const at = waitRunsAt(automation)
    return at === undefined ? '仅执行一次' : `仅执行一次，${clock(at)}`
  }
  const timed = hasAutomationSchedule(automation) ? scheduleWords(automation.rrule) : null
  return [timed, automation.on?.length ? '有新动态时' : null].filter(Boolean).join('，')
}

/** How the newest run went. One made up for later says its own time too. */
export function lastOf(run: AutomationRun | undefined, waits: readonly LumaLimitWait[] = []): string | null {
  if (!run) {
    return null
  }
  const began = run.startedAt ?? run.createdAt
  const at = clock(run.trigger === 'scheduled' && !run.status.startsWith('skipped_') ? began : run.scheduledFor).replace('今晚', '今天')
  const late = run.trigger === 'scheduled' && began - run.scheduledFor > LATE_MS && !run.status.startsWith('skipped_') ? `（原定 ${hour(run.scheduledFor)}）` : ''
  if (run.status === 'completed') {
    return `上次 ${at}${late}，已完成`
  }
  if (!isFinalAutomationRunStatus(run.status)) {
    const wait = waits.find(({ sessionId }) => sessionId === run.chatSessionId)
    return wait ? `额度已用完，${goesOnWords(wait)}` : '正在处理'
  }
  return `上次 ${at}${late}，${run.status === 'dispatch_failed' || run.status === 'skipped_unavailable' ? '执行失败' : '未执行'}：${timerWhy(run) ?? '执行中断'}`
}

/** A time the editor cannot show (「每 3 小时」) starts it from every morning. */
function timeOf(automation: Automation): LumaTimerTime {
  if (automation.once) {
    return { kind: 'once', at: waitRunsAt(automation) ?? Date.now() }
  }
  const schedule = describeAutomationSchedule(automation.rrule)
  return schedule.kind === 'daily' || schedule.kind === 'weekdays'
    ? { kind: schedule.kind, hour: schedule.hour, minute: schedule.minute }
    : schedule.kind === 'weekly'
      ? { kind: 'weekly', hour: schedule.hour, minute: schedule.minute, day: schedule.dayOfWeek }
      : { kind: 'daily', hour: 8, minute: 0 }
}

/** What `automation.update` needs for a new time. */
export function timeUpdates(time: LumaTimerTime, now = Date.now()): object {
  return time.kind === 'once'
    ? { once: { by: time.at } }
    : {
        rrule: buildAutomationRrule({
          preset: time.kind,
          hour: time.hour,
          minute: time.minute,
          ...(time.kind === 'weekly' ? { dayOfWeek: time.day } : {})
        }),
        dtstart: now
      }
}

function toTimer(automation: Automation, runs: readonly AutomationRun[], waits: readonly LumaLimitWait[], stopped: LumaStoppedTimers): LumaTimer {
  const mine = runs.filter((run) => run.automationId === automation.id)
  const last = mine.toSorted((a, b) => b.createdAt - a.createdAt)[0]
  const going = mine.some(({ status }) => !isFinalAutomationRunStatus(status))
  const nextAt = !automation.enabled || (automation.once && going)
    ? null
    : automation.once !== undefined
      ? (waitRunsAt(automation) ?? null)
      : hasAutomationSchedule(automation)
        ? (automation.nextRunAt ?? null)
        : null
  // Its time has come, and its Bot has no quota to do it with yet.
  const held = !going && nextAt !== null && nextAt < Date.now() && waits.some(({ botId }) => botId === automation.bot?.botId)
  return {
    id: automation.id,
    name: automation.name,
    botId: automation.bot?.botId ?? null,
    when: whenOf(automation),
    next:
      automation.enabled && !automation.once && hasAutomationSchedule(automation) ? clock(automation.nextRunAt) : null,
    nextAt,
    last: held ? '等待额度恢复后执行' : lastOf(last, waits),
    failed: last?.status === 'dispatch_failed' || last?.status === 'skipped_unavailable',
    on: automation.enabled,
    once: automation.once !== undefined,
    going,
    stopped: automation.enabled ? null : (stopped[automation.id]?.why ?? null),
    time: timeOf(automation)
  }
}

async function read(): Promise<LumaTimer[]> {
  const [{ automations, firedWaits = [] }, { runs }, stopped, waits] = await Promise.all([
    call<{ automations: Automation[]; firedWaits?: string[] }>('automation.list'),
    call<{ runs: AutomationRun[] }>('automation.runs', {}),
    readStoppedTimers(),
    readLimitWaits()
  ])
  // One that began stays in the list while it is at it: that is when the owner looks for it.
  const over = (id: string): boolean => firedWaits.includes(id) && !runs.some((run) => run.automationId === id && !isFinalAutomationRunStatus(run.status))
  return automations.filter(({ id }) => !over(id)).map((automation) => toTimer(automation, runs, waits, stopped))
}

function sameTimers(a: readonly LumaTimer[] | null, b: readonly LumaTimer[]): boolean {
  if (!a || a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i]!
    const y = b[i]!
    if (
      x.id !== y.id ||
      x.name !== y.name ||
      x.botId !== y.botId ||
      x.when !== y.when ||
      x.next !== y.next ||
      x.nextAt !== y.nextAt ||
      x.last !== y.last ||
      x.on !== y.on ||
      x.once !== y.once
    ) {
      return false
    }
  }
  return true
}

export function useLumaTimers(poll = true): {
  timers: readonly LumaTimer[] | null
  failed: boolean
  /** Does one thing and reads the list again; what went wrong is said. */
  act: (method: 'automation.update' | 'automation.runNow' | 'automation.delete', params: object) => Promise<boolean>
} {
  const [timers, setTimers] = useState<readonly LumaTimer[] | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(
    () =>
      read().then(
        (next) => {
          setTimers((prev) => (sameTimers(prev, next) ? prev : next))
          setFailed((prev) => (prev ? false : prev))
        },
        (error: unknown) => {
          console.error('[luma] timers could not be read', error)
          setFailed(true)
        }
      ),
    []
  )
  useEffect(() => {
    void load()
    if (!poll) {
      return
    }
    const tick = (): void => {
      if (!document.hidden) {
        void load()
      }
    }
    const timer = window.setInterval(tick, AGAIN_MS)
    const onVisible = (): void => {
      if (!document.hidden) {
        void load()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [poll, load])
  const act = useCallback(
    async (method: string, params: object) => {
      const done = await call(method, params).then(
        () => true,
        (error: unknown) => {
          lumaError(error)
          return false
        }
      )
      await load()
      return done
    },
    [load]
  )
  return { timers, failed, act }
}
