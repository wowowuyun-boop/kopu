import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { AutomationCreateInput } from '../../shared/automations/automation-definition'
import { EVENT_ONLY_SCHEDULE } from '../../shared/automation-event-triggers'
import { REMINDER_GRACE_MINUTES, WORK_GRACE_MINUTES } from '../../shared/luma/timer-words'
import { AutomationService } from '../automations/automation-service'
import { bot, storeWith } from '../automations/automation-launch.test-fixture'
import type { BotRunCompletion } from '../bots/bot-run-results'
import { closeTestStores, testState } from '../persistence/persistence-test-harness'
import { createLumaTimers, isGoing, lumaTimerDefaults, noteTimerChanged, stoppedTimers } from './luma-timers'

vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(`encrypted:${text}`),
    decryptString: (cipher: Buffer) => cipher.toString().slice('encrypted:'.length)
  }
}))
vi.mock('../orca-profiles/profile-storage-paths', () => ({ getProfileUserDataPath: () => testState.dir }))

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const FAILED: BotRunCompletion = { status: 'dispatch_failed', error: 'Error: Insufficient Balance' }
const DONE: BotRunCompletion = { status: 'completed', outputSnapshot: { format: 'plain_text', content: '好了', capturedAt: 0, truncated: false } }

// Loaded on first use, which takes real time the pretend clock knows nothing of.
beforeAll(() => import('../automations/dispatch/automation-dispatch-request'))
beforeEach(() => {
  testState.dir = mkdtempSync(join(tmpdir(), 'luma-timers-'))
  vi.stubEnv('LUMA_ROOT', testState.dir)
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date(2026, 10, 9, 7, 30))
})
afterEach(async () => {
  await closeTestStores()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  rmSync(testState.dir, { recursive: true, force: true })
})

/** This computer's clock, which timed work follows. */
const localMinute = (at: number): string => {
  const local = new Date(at - new Date(at).getTimezoneOffset() * MINUTE)
  return local.toISOString().slice(0, 16)
}

/** A Bot's timed work on the real scheduler and store, with a pretend Bot and a clock moved by hand. */
async function setup(input: Partial<AutomationCreateInput> = {}) {
  const { store, automation } = await storeWith({
    name: '整理账',
    prompt: '整理这周的账',
    rrule: 'FREQ=DAILY;BYHOUR=8;BYMINUTE=0',
    dtstart: Date.now(),
    missedRunGraceMinutes: WORK_GRACE_MINUTES,
    bot: { botId: bot.id, runsIn: 'chat', resultsTo: 'chat' },
    projectId: '',
    ...input
  })
  const state = { waits: false, ends: [] as (BotRunCompletion | 'later')[] }
  const texts: string[] = []
  const said: string[] = []
  const told: string[] = []
  const open: ((end: BotRunCompletion) => void)[] = []
  const luma = createLumaTimers({
    list: () => store.listAutomations(),
    runsOf: (id) => store.listAutomationRuns(id),
    botOf: () => bot,
    waiting: () => state.waits,
    say: async (_automation, text) => void said.push(text),
    tell: (_bot, text) => void told.push(text),
    stop: async (id) => void store.updateAutomation(id, { enabled: false })
  })
  const start = (): AutomationService => {
    const service = new AutomationService(store, {
      tickMs: 15_000,
      luma,
      terminalLauncher: { launch: () => Promise.reject(new Error('a Bot needs no terminal')), available: () => true },
      botDispatcher: async ({ run, gate }) => {
        texts.push(localMinute(run.scheduledFor))
        const end = state.ends.shift() ?? DONE
        const launch = {
          sessionKind: 'chat' as const,
          workspaceId: 'folder:f1',
          terminalSessionId: null,
          chatSessionId: 'home-chat',
          completion: end === 'later' ? new Promise<BotRunCompletion>((resolve) => open.push(resolve)) : Promise.resolve(end)
        }
        gate.accept(launch)
        return launch
      }
    })
    service.once = {
      expire: async () => undefined,
      remove: async (id) => store.deleteAutomation(id)
    }
    service.start()
    return service
  }
  const settle = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms)
    // The launch module is loaded outside the pretend clock.
    for (let step = 0; step < 40; step += 1) {
      await new Promise((resolve) => setImmediate(resolve))
      await vi.advanceTimersByTimeAsync(0)
    }
  }
  const statuses = (): string[] =>
    store
      .listAutomationRuns(automation.id)
      .toSorted((a, b) => a.scheduledFor - b.scheduledFor)
      .map(({ status }) => status)
  return { store, automation, state, texts, said, told, open, start, settle, statuses }
}

it('runs on the minute, every day anew', async () => {
  const { start, settle, texts, told } = await setup()
  const service = start()
  await settle(29 * MINUTE + 50_000)
  expect(texts).toEqual([])
  await settle(25_000)
  expect(texts).toEqual(['2026-11-09T08:00'])
  await settle(24 * HOUR)
  expect(texts).toEqual(['2026-11-09T08:00', '2026-11-10T08:00'])
  expect(told).toEqual(['好了', '好了'])
  service.stop()
})

it('makes up once for work missed while the computer was off, however many times passed', async () => {
  const { start, settle, texts, said } = await setup()
  vi.setSystemTime(new Date(2026, 10, 12, 9, 12))
  const service = start()
  await settle(2 * MINUTE)
  expect(texts).toEqual(['2026-11-12T08:00'])
  await settle(HOUR)
  expect(texts).toHaveLength(1)
  service.stop()
  start()
  await settle(HOUR)
  expect(texts).toHaveLength(1)
  expect(said).toEqual([])
})

it('makes up for what fell due while the computer slept, once it has woken', async () => {
  const { start, settle, texts } = await setup()
  const service = start()
  const awake = { yes: true }
  service.wakeGate.settled = () => awake.yes
  await settle(MINUTE)
  awake.yes = false
  vi.setSystemTime(new Date(2026, 10, 9, 10, 0))
  await settle(MINUTE)
  expect(texts).toEqual([])
  awake.yes = true
  await settle(MINUTE)
  expect(texts).toEqual(['2026-11-09T08:00'])
  service.stop()
})

it('reminds a little late, and past an hour only says that it was missed', async () => {
  const { start, settle, texts, said, statuses } = await setup({ name: '喝水', prompt: '提醒主人喝水', missedRunGraceMinutes: REMINDER_GRACE_MINUTES })
  vi.setSystemTime(new Date(2026, 10, 9, 8, 40))
  start().stop()
  const service = start()
  await settle(MINUTE)
  expect(texts).toEqual(['2026-11-09T08:00'])
  service.stop()
  vi.setSystemTime(new Date(2026, 10, 10, 12, 0))
  const next = start()
  await settle(MINUTE)
  expect(texts).toHaveLength(1)
  expect(said).toHaveLength(1)
  expect(said[0]).toContain('「喝水」的提醒因电脑或 Kopu 未运行而错过')
  expect(statuses()).toEqual(['completed', 'skipped_missed'])
  next.stop()
})

it('does a one-time thing once: late work is done, a reminder long past is told as missed and gone', async () => {
  const by = new Date(2026, 10, 9, 15, 0).getTime()
  const work = await setup({ ...EVENT_ONLY_SCHEDULE, once: { by } })
  vi.setSystemTime(new Date(2026, 10, 11, 9, 0))
  const first = work.start()
  await work.settle(2 * MINUTE)
  expect(work.texts).toHaveLength(1)
  expect(work.store.listAutomations()).toEqual([])
  first.stop()

  vi.setSystemTime(new Date(2026, 10, 9, 7, 30))
  const reminder = await setup({ ...EVENT_ONLY_SCHEDULE, once: { by }, name: '开会', prompt: '提醒主人开会', missedRunGraceMinutes: REMINDER_GRACE_MINUTES })
  vi.setSystemTime(new Date(2026, 10, 11, 9, 0))
  const second = reminder.start()
  await reminder.settle(2 * MINUTE)
  expect(reminder.texts).toEqual([])
  expect(reminder.said).toHaveLength(1)
  expect(reminder.store.listAutomations()).toEqual([])
  second.stop()
})

it('never runs over itself: the next time is skipped while the last one is still at it', async () => {
  const { start, settle, state, texts, open, statuses, store, automation } = await setup({ rrule: 'FREQ=HOURLY;BYMINUTE=0' })
  state.ends = ['later']
  const service = start()
  await settle(31 * MINUTE)
  expect(isGoing(store.listAutomationRuns(automation.id))).toBe(true)
  await settle(2 * HOUR)
  expect(texts).toEqual(['2026-11-09T08:00'])
  open[0]?.(DONE)
  await settle(HOUR)
  expect(texts).toEqual(['2026-11-09T08:00', '2026-11-09T11:00'])
  expect(statuses()).toEqual(['completed', 'skipped_unavailable', 'completed'])
  service.stop()
})

it('holds work while its Bot waits for an account to come back, then does it once', async () => {
  const { start, settle, state, texts, said } = await setup({ rrule: 'FREQ=HOURLY;BYMINUTE=0' })
  state.waits = true
  const service = start()
  await settle(3 * HOUR)
  expect(texts).toEqual([])
  state.waits = false
  await settle(MINUTE)
  expect(texts).toEqual(['2026-11-09T10:00'])
  expect(said).toEqual([])
  service.stop()
})

it('reminds by itself when its Bot has no quota to speak with', async () => {
  const { start, settle, state, texts, said, statuses } = await setup({ name: '提醒喝水', prompt: '提醒主人喝水', missedRunGraceMinutes: REMINDER_GRACE_MINUTES })
  state.waits = true
  const service = start()
  await settle(40 * MINUTE)
  expect(texts).toEqual([])
  expect(said).toEqual(['定时提醒：喝水。'])
  expect(statuses()).toEqual(['completed'])
  service.stop()
})

it('stops itself after failing three times in a row, and counts anew once switched on again', async () => {
  const { start, settle, state, store, automation, texts, said, told } = await setup({ rrule: 'FREQ=HOURLY;BYMINUTE=0' })
  state.ends = [FAILED, FAILED, DONE, FAILED, FAILED, FAILED, FAILED]
  const service = start()
  await settle(5 * HOUR)
  expect(store.listAutomations()[0]?.enabled).toBe(true)
  await settle(5 * HOUR)
  expect(store.listAutomations()[0]?.enabled).toBe(false)
  expect(texts).toHaveLength(6)
  expect(said).toHaveLength(1)
  expect(said[0]).toContain('连续 3 次执行失败（余额不足）')
  expect(told[0]).toBe('「整理账」执行失败：余额不足。')
  expect(await stoppedTimers()).toMatchObject({ [automation.id]: { why: '余额不足' } })

  await noteTimerChanged(automation.id, { enabled: true })
  store.updateAutomation(automation.id, { enabled: true })
  await settle(HOUR)
  expect(texts).toHaveLength(7)
  expect(store.listAutomations()[0]?.enabled).toBe(true)
  expect(await stoppedTimers()).toEqual({})
  service.stop()
})

it('gives a new one its Bot’s own chat and how late still counts, unless told otherwise', () => {
  const target = { botId: 'b', runsIn: 'new' as const, resultsTo: 'chat' as const }
  expect(lumaTimerDefaults({ name: '喝水', prompt: '提醒主人喝水', bot: target }, { runsIn: false })).toMatchObject({
    bot: { runsIn: 'chat' },
    missedRunGraceMinutes: REMINDER_GRACE_MINUTES
  })
  expect(lumaTimerDefaults({ name: '周账', prompt: '整理这周的账', bot: target }, { runsIn: true })).toMatchObject({
    bot: { runsIn: 'new' },
    missedRunGraceMinutes: WORK_GRACE_MINUTES
  })
})
