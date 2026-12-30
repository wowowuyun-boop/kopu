// The programs behind a ChatGPT or Google account, fetched for a user who has none. Orca's installer does the work
// (managed-runtime-installation.ts); here is only who may, and the one line the log keeps of it.
import type { ManagedRuntimeInstallState, ManagedRuntimeOperation } from '../../shared/agent-launch/installation/managed-runtime-install'
import { logEvent } from './luma-diagnostics'
import { LumaError } from './luma-store'

/** Only the package for others. The owner's own copy brings its programs along and never fetches one. */
export const mayDownloadPrograms = (): boolean => !process.env.LUMA_MODE || process.env.LUMA_MODE === 'public'

export function requireDownloads(): void {
  if (!mayDownloadPrograms()) {
    throw new LumaError('fixed', '当前版本已包含所需程序，无需下载。')
  }
}

type Installation = {
  status: (fresh?: boolean) => Promise<Pick<ManagedRuntimeInstallState, 'operation'>>
  subscribe: (changed: () => void) => () => void
}
const ENDS: Partial<Record<ManagedRuntimeOperation['phase'], string>> = { succeeded: 'success', failed: 'failed', cancelled: 'cancelled' }
const noted = new Set<string>()

/** Which one, how it went and how long it took: never an address or a place on the disk. */
export function noteDownload(agent: string, installation: Installation, { id }: Pick<ManagedRuntimeOperation, 'id'>, log = logEvent): void {
  // Pressing again joins the download under way.
  if (noted.has(id)) {
    return
  }
  noted.add(id)
  const start = Date.now()
  const stop = installation.subscribe(() => {
    void installation.status(false).then(({ operation }) => {
      // Another one began before this was read: only a stopped or failed one makes room for it.
      const state = operation?.id === id ? ENDS[operation.phase] : 'unknown'
      if (state && noted.delete(id)) {
        stop()
        log('download', { provider: agent, state, ms: Date.now() - start })
      }
    }, () => {})
  })
}
