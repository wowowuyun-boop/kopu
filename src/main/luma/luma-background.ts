// What Luma's host keeps doing by itself: watching the proxy, backing up, and dropping old copies.
import type { Store } from '../persistence/loading-store/store'
import { join } from 'node:path'
import { logFaults } from './luma-diagnostics'
import { refreshDshRuntime } from './luma-dsh-refresh'
import { syncManagedServices } from './luma-model-services'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { takeOldRules } from './luma-book'
import { startJobs } from './luma-jobs'
import { moveNotebook } from './luma-notebook-move'
import { setLumaRuntime } from './luma-runtime'
import { makeFirstBots, renewSouls } from './luma-first-bots'
import { installAgyGuard } from './luma-agy-guard'
import { startSilentWatch } from './luma-silent'
import { startStanding } from './luma-standing'
import { moveOldWork } from './luma-workspace-move'
import { usualWorkspace } from './luma-workspace'
import { workWithoutAsking } from './luma-usual-level'
import { mainBotOf } from './luma-about'
import { botHomes } from '../../shared/bots/bot-home-of'
import { writeInChat } from '../bots/bot-chat-status-line'
import { requireStructuredHost } from '../bots/bot-structured-host'
import { pruneLumaAsks } from './luma-asks'
import { scheduleBackups } from './luma-backup'
import { watchLumaProxy } from './luma-proxy-state'
import { pruneSaved } from './luma-undo'

let started = false

export type StartLumaBackgroundOptions = {
  /** Defers non-blocking disk/SQLite housekeeping until after the first desktop window paints. */
  deferAfterWindow?: (task: () => void) => void
}

/** Called by whichever process hosts the runtime. */
export function startLumaBackground(
  runtime: OrcaRuntimeService,
  store: () => Store | null,
  options?: StartLumaBackgroundOptions
): void {
  const root = process.env.LUMA_ROOT
  if (!root || started) {
    return
  }
  started = true
  logFaults()
  setLumaRuntime(runtime, store)
  // First: agents started before it is there are held to the narrower rules until they start again.
  void startStanding(runtime).catch((error: unknown) => console.warn('[luma] guards can not be answered', error))
  // Never behind the window: an agent picked up again could act before it is there.
  void installAgyGuard().catch((error: unknown) => console.warn('[luma] Antigravity check not installed', error))
  watchLumaProxy()
  scheduleBackups(root, usualWorkspace)
  const defer = options?.deferAfterWindow ?? ((task: () => void) => task())
  const runBotUpgrades = (): void => {
    void workWithoutAsking(runtime)
      .catch((error: unknown) => console.warn('[luma] new Bots still ask for each step, tried again next start', error))
      .then(() => makeFirstBots(runtime))
      .catch((error: unknown) => console.warn('[luma] first Bots not made, tried again next start', error))
      .then(() => renewSouls(runtime))
      .catch((error: unknown) => console.warn('[luma] old lines in SOUL.md not renewed, tried again next start', error))
      .then(() => takeOldRules(runtime))
      .catch((error: unknown) => console.warn('[luma] rules in SOUL.md not moved to their page, tried again next start', error))
      .then(() => moveNotebook(runtime))
      .then(({ moved }) => moved > 0 && console.warn('[luma] notebook lines moved into memory:', moved))
      .catch((error: unknown) => console.warn('[luma] notebook not moved, tried again next start', error))
  }
  // A brand-new install needs its starter Bot immediately; existing installs defer SOUL/rule/notebook sweeps past first paint.
  if (runtime.bots.list().length === 0) {
    runBotUpgrades()
  } else {
    defer(runBotUpgrades)
  }
  defer(() => {
    void moveOldWork()
      .then(async (moved) => {
        if (moved && moved.copied > 0) {
          const main = mainBotOf(runtime.bots.list())
          const bot = runtime.bots.list().find(({ id }) => id === main)
          await requireStructuredHost(runtime)
          writeInChat(bot && botHomes(bot)[0]?.sessionId, { kind: 'status', text: `此前生成的 ${moved.copied} 个文件已复制到「文档」中的 Kopu 文件夹。原文件已保留。` }, 'luma-note:work-moved')
        }
      })
      .catch((error: unknown) => console.warn('[luma] earlier work not copied, tried again next start', error))
  })
  defer(() => {
    // Services saved by an earlier version learn what this one knows of their models.
    void syncManagedServices(join(root, 'home'))
      .then((changed) => (changed ? refreshDshRuntime() : undefined))
      .catch((error: unknown) => console.warn('[luma] saved model services not brought up to date, tried again next start', error))
    void startJobs(runtime).catch((error: unknown) => console.warn('[luma] jobs not picked up', error))
  })
  defer(() => {
    startSilentWatch(runtime)
    // Only deletes ask files older than 24h, so running right after first paint stays safe alongside live guards.
    pruneLumaAsks()
    void pruneSaved().catch((error: unknown) => console.warn('[luma] old copies not dropped', error))
  })
}
