import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import type { UpdateInfo } from 'electron-updater'
import type { QuitAndInstallAdmission, UpdateStatus } from '../../shared/updater/update-status-types'
import { logEvent } from '../luma/luma-diagnostics'
import { loadElectronAutoUpdater } from './electron-updater-loader'
import { prepareElectronUpdaterProxySession } from './lifecycle/electron-updater-proxy-session'
import type { UpdaterSetupOptions } from './lifecycle/updater-setup'

export function publicFeed(mode: string | undefined, bin: string | undefined): string | null {
  if (mode !== 'public' || !bin) return null
  try {
    const config = JSON.parse(readFileSync(join(bin, 'app', 'dev-app-update.yml'), 'utf8'))
    const url = new URL(config.url)
    return config.provider === 'generic' && url.protocol === 'https:' && !url.username && !url.password &&
      !url.search && !url.hash ? url.href : null
  } catch {
    return null
  }
}

export function installerInfo(info: UpdateInfo) {
  const file = info.files?.[0]
  if (info.files?.length !== 1 || !file || 'packages' in info || file.isAdminRightsRequired ||
      !/^Kopu-[A-Za-z0-9.-]+-Setup\.exe$/.test(file.url) ||
      !Number.isSafeInteger(file.size) || !file.size || file.size <= 0 ||
      !/^[A-Za-z0-9+/]{86}==$/.test(file.sha512)) throw Error('Invalid installer')
  return { sha512: file.sha512, size: file.size }
}

export async function verifyInstaller(path: string, info: ReturnType<typeof installerInfo>): Promise<void> {
  const hash = createHash('sha512')
  if ((await stat(path)).size === info.size) {
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    if (hash.digest('base64') === info.sha512) return
  }
  await rm(path, { force: true })
  throw Error('Invalid download')
}

export function setupLumaUpdate(url: string, window: BrowserWindow | null, opts?: UpdaterSetupOptions) {
  prepareElectronUpdaterProxySession()
  const engine = loadElectronAutoUpdater()
  engine.logger = null
  engine.forceDevUpdateConfig = true
  engine.autoDownload = false
  engine.autoInstallOnAppQuit = false
  engine.allowPrerelease = true
  engine.allowDowngrade = false
  engine.disableDifferentialDownload = true
  engine.disableWebInstaller = true
  engine.setFeedURL({ provider: 'generic', url, channel: 'latest', useMultipleRangeRequest: false })

  let status: UpdateStatus = { state: 'idle' }
  let expected: ReturnType<typeof installerInfo> | undefined
  let installer: string | undefined
  const send = (next: UpdateStatus): void => {
    status = next
    const target = opts?.getMainWindow?.() ?? window
    if (target && !target.isDestroyed()) target.webContents.send('updater:status', next)
  }
  const fail = (): void => {
    installer = undefined
    send({ state: 'error', message: '更新没成功，点一下重试' })
  }
  engine.on('error', () => {
    if (status.state === 'downloaded') fail()
  })
  engine.on('download-progress', ({ percent }) => {
    if (status.state === 'downloading') send({ ...status, percent: Math.floor(percent) })
  })
  async function check(): Promise<void> {
    if (!['idle', 'error', 'not-available'].includes(status.state)) return
    send({ state: 'checking' })
    try {
      const result = await engine.checkForUpdates().catch(() => {
        logEvent('update-unavailable', {})
        return null
      })
      if (!result?.isUpdateAvailable) return send({ state: 'not-available' })
      expected = installerInfo(result.updateInfo)
      send({ state: 'available', version: result.updateInfo.version, changelog: null })
    } catch {
      fail()
    }
  }
  async function download(): Promise<void> {
    if (status.state !== 'available' || !expected) return
    const { version } = status
    send({ state: 'downloading', version, percent: 0 })
    try {
      const [file] = await engine.downloadUpdate()
      if (!file) throw Error('Missing installer')
      await verifyInstaller(file, expected)
      installer = file
      send({ state: 'downloaded', version })
    } catch {
      fail()
    }
  }
  function install(): QuitAndInstallAdmission {
    if (status.state !== 'downloaded' || !installer || !expected) return { accepted: false, reason: 'unsupported-install' }
    if (status.installing || opts?.teamRestart?.hasWorkingAgents()) return { accepted: false, reason: 'busy' }
    const ready = status
    send({ ...ready, installing: true })
    void verifyInstaller(installer, expected).then(async () => {
      const { leftNow } = await import('../luma/luma-quit')
      if ((await leftNow()).work.length || opts?.teamRestart?.hasWorkingAgents()) {
        send({ ...ready, automaticInstallHeld: true })
        return
      }
      engine.quitAndInstall(true, true)
    }).catch(fail)
    return { accepted: true }
  }
  void check()
  const timer = setInterval(() => void check(), 6 * 60 * 60_000)
  timer.unref()
  return { check, download, install, status: () => status }
}
