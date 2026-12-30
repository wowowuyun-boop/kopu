// Timed work in the owner's words: whether it only reminds, how late is too late, and why one did not get done.
import type { Automation } from '../automations/automation-definition'
import { AUTOMATION_RUN_CANCELLED_ERROR, type AutomationRun } from '../automations/history/automation-run'
import { clock, hour } from './clock-words'
import { OUT_OF_MONEY } from './limit-facts'

const MINUTE = 60_000
/** A reminder this late is over: the owner is told it was missed, not reminded as if on time. */
export const REMINDER_GRACE_MINUTES = 60
/** Work is worth doing late; only the newest time missed is made up for, and once. */
export const WORK_GRACE_MINUTES = 30 * 24 * 60
/** Past this it was missed and made up for; within it, the clock and a busy chat. */
export const LATE_MS = 5 * MINUTE
/** So many times in a row, and it stops by itself. */
export const FAILS_TO_STOP = 3
/** Before the id of a line Lumako writes into a chat about timed work. */
export const TIMER_LINE = 'luma-timer'

const REMINDS = /提醒|叫我|喊我|催我|别忘|记得|闹钟|remind/i
/** Said by the Bot as it makes one, and else read from its words. */
export const isReminder = ({ name, prompt, missedRunGraceMinutes }: Pick<Automation, 'name' | 'prompt'> & { missedRunGraceMinutes?: number }): boolean =>
  missedRunGraceMinutes === REMINDER_GRACE_MINUTES ||
  (missedRunGraceMinutes !== WORK_GRACE_MINUTES && REMINDS.test(`${name}\n${prompt}`))

/** `提醒喝水` and `喝水提醒` are both about `喝水`. */
export const aboutWhat = (name: string): string =>
  name.replace(/^(?:提醒我?|叫我|喊我|别忘了?|记得)|提醒$/g, '').trim() || name

export const lateWords = (due: number, now = Date.now()): string => `原定 ${hour(due, now)} 执行，已补执行`

type Ended = Pick<AutomationRun, 'status' | 'error'> & Partial<Pick<AutomationRun, 'errorCode' | 'providerDetail'>>

/** Stopped by the owner's own hand, or cut off with Lumako itself: no failing of the work. */
export const wasStopped = ({ error, errorCode }: Ended): boolean =>
  error === AUTOMATION_RUN_CANCELLED_ERROR || errorCode === 'runCancelled' || errorCode === 'agentInterruptedOpenChat' || /\(cancellation\)/.test(error ?? '')

/** Why it did not get done, short enough for a list. */
export function timerWhy(run: Ended): string | null {
  if (run.status === 'completed' || run.status === 'pending' || run.status === 'dispatching' || run.status === 'dispatched') {
    return null
  }
  if (run.status === 'skipped_missed') {
    return '未运行，已超过补执行时限'
  }
  if (run.errorCode === 'earlierRunQueued') {
    return '上次任务未完成'
  }
  if (wasStopped(run)) {
    return run.errorCode === 'agentInterruptedOpenChat' ? '执行期间 Kopu 已关闭' : '已手动停止'
  }
  const said = `${run.error ?? ''}\n${run.providerDetail ?? ''}`
  if (OUT_OF_MONEY.test(said)) {
    return '余额不足'
  }
  if (/quota|usage limit|rate limit|hit (?:its|your|the) limit|\b429\b|额度/i.test(said)) {
    return '额度已用完'
  }
  if (/unauthori[sz]ed|api key|not (?:logged|signed) in|sign in|\b(401|403)\b|登录/i.test(said)) {
    return '未登录或密钥已失效'
  }
  if (/代理|proxy|ECONN|ENOTFOUND|network|offline|fetch failed|socket|timed? ?out/i.test(said)) {
    return '无法连接网络'
  }
  if (run.errorCode === 'botMissing') {
    return '执行任务的 Bot 已删除'
  }
  return run.status === 'dispatch_failed' ? '执行失败' : '未启动'
}

/** Its last few runs, newest first, all went wrong by themselves since the owner last touched it. */
export function failedInARow(
  runs: readonly (Ended & Pick<AutomationRun, 'createdAt'>)[],
  since = 0,
  times = FAILS_TO_STOP
): boolean {
  const ended = runs
    .filter((run) => run.createdAt >= since && (run.status === 'completed' || run.status === 'dispatch_failed') && !wasStopped(run))
    .toSorted((a, b) => b.createdAt - a.createdAt)
    .slice(0, times)
  return ended.length === times && ended.every(({ status }) => status === 'dispatch_failed')
}

/** Beside a run that starts well after its time, so the Bot does not speak as if it were on time. */
export function lateNote(automation: Pick<Automation, 'name' | 'prompt'>, dueAt: number, now = Date.now()): string {
  return now - dueAt > LATE_MS
    ? `[Kopu：这件事本来该在 ${clock(dueAt, now)} 做，那时没能做，现在（${clock(now, now)}）补上，只补这一次。界面上已经写了「本来该 ${hour(dueAt, now)} 做，刚补上」，你不用再写，也别说得像准时一样${isReminder(automation) ? '；提醒的事要是时候已经过了，就照实说' : ''}。]`
    : ''
}
