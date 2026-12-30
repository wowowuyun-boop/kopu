// 已经登录的账号，用户自己的程序换了版本或卸载了：开机后在后台下一份 Kopu 自己的。没登录的不下，等他点「登录」。
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { agyCredentialPresence } from '../antigravity/agy-credential-presence'
import { normalizeCodexRuntimeSelection } from '../codex-accounts/account-management/runtime-selection'
import type { ManagedRuntimeInstallation } from '../node-runtime/managed-runtime-installation'
import { noteDownload } from './luma-downloads'

type Agent = 'codex' | 'antigravity'
type Settings = Parameters<typeof normalizeCodexRuntimeSelection>[0] & Partial<GlobalSettings>

/** Only whether a sign-in is there in Kopu's own folders; it is not read. */
async function signedIn(agent: Agent, settings: Settings): Promise<boolean> {
  return agent === 'codex'
    ? normalizeCodexRuntimeSelection(settings).host !== null ||
        existsSync(join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'auth.json'))
    : (await agyCredentialPresence(homedir(), { requireConfirmedCredentials: true })) === 'present'
}

export async function replaceLostPrograms(
  settings: () => Settings,
  installationOf: (agent: Agent) => Pick<ManagedRuntimeInstallation, 'status' | 'subscribe' | 'install'>,
  has: typeof signedIn = signedIn
): Promise<void> {
  if (process.env.LUMA_MODE !== 'public') {
    return
  }
  for (const agent of ['codex', 'antigravity'] as const) {
    try {
      const installation = installationOf(agent)
      const { source, available, operation } = await installation.status()
      if (source === null && available && operation === null && (await has(agent, settings()))) {
        noteDownload(agent, installation, installation.install())
      }
    } catch (error) {
      console.warn(`[luma] ${agent} was not replaced`, error)
    }
  }
}
