import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installerInfo, publicFeed, setupLumaUpdate, verifyInstaller } from './luma-update'

const { engine, leftNow } = vi.hoisted(() => ({
  engine: {
    setFeedURL: vi.fn(),
    on: vi.fn(),
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn()
  },
  leftNow: vi.fn()
}))
vi.mock('./lifecycle/electron-updater-proxy-session', () => ({ prepareElectronUpdaterProxySession: vi.fn() }))
vi.mock('./electron-updater-loader', () => ({ loadElectronAutoUpdater: () => engine }))
vi.mock('../luma/luma-quit', () => ({ leftNow }))

let bin: string
beforeEach(() => {
  bin = mkdtempSync(join(tmpdir(), 'update-test-'))
  mkdirSync(join(bin, 'app'))
})
afterEach(() => rmSync(bin, { recursive: true, force: true }))

it('never enables an owner, unconfigured or insecure feed', () => {
  const config = (url: string) => writeFileSync(join(bin, 'app', 'dev-app-update.yml'), JSON.stringify({ provider: 'generic', url }))
  expect(publicFeed('public', bin)).toBeNull()
  for (const value of ['', 'http://example.org', 'https://user:pass@localhost/', 'file:///update']) {
    config(value)
    expect(publicFeed('public', bin)).toBeNull()
  }
  config('https://example.org/windows/')
  expect(publicFeed('user', bin)).toBeNull()
  expect(publicFeed(undefined, bin)).toBeNull()
  expect(publicFeed('public', bin)).toBe('https://example.org/windows/')
})

it('rejects incomplete or remote metadata and discards changed or truncated bytes', async () => {
  const file = join(bin, 'Kopu-0.1.0-test5-Setup.exe')
  const sha512 = createHash('sha512').update('new').digest('base64')
  const entry = { size: 3, sha512, url: 'Kopu-0.1.0-test5-Setup.exe' }
  const info = { version: '0.1.0-test5', files: [entry], path: entry.url, sha512, releaseDate: '2026-12-28' }
  for (const patch of [{ size: 0 }, { sha512: '' }, { url: 'http://example.org/bad.exe' }, { url: '../bad.exe' }, { isAdminRightsRequired: true }]) {
    expect(() => installerInfo({ ...info, files: [{ ...entry, ...patch }] })).toThrow()
  }
  const expected = installerInfo(info)
  writeFileSync(file, 'new')
  await verifyInstaller(file, expected)
  for (const value of ['ne', 'bad']) {
    writeFileSync(file, value)
    await expect(verifyInstaller(file, expected)).rejects.toThrow()
    expect(existsSync(file)).toBe(false)
  }
})

it('waits for a click and checks for busy bots both before and after verifying the installer', async () => {
  const url = 'Kopu-0.1.0-test5-Setup.exe'
  const file = join(bin, url)
  writeFileSync(file, 'new')
  const sha512 = createHash('sha512').update('new').digest('base64')
  engine.checkForUpdates.mockResolvedValue({
    isUpdateAvailable: true,
    updateInfo: { version: '0.1.0-test5', files: [{ url, sha512, size: 3 }] }
  })
  engine.downloadUpdate.mockResolvedValue([file])
  let busy = true
  const update = setupLumaUpdate('https://example.org/windows/', null, {
    teamRestart: { scope: () => undefined, hasWorkingAgents: () => busy }
  })
  await vi.waitFor(() => expect(update.status().state).toBe('available'))
  expect(engine.downloadUpdate).not.toHaveBeenCalled()
  await update.download()
  expect(update.install()).toEqual({ accepted: false, reason: 'busy' })
  busy = false
  leftNow.mockResolvedValue({ work: [{ who: 'Kopu', asks: false }] })
  expect(update.install().accepted).toBe(true)
  await vi.waitFor(() => expect(update.status()).toMatchObject({ automaticInstallHeld: true }))
  expect(engine.quitAndInstall).not.toHaveBeenCalled()
  leftNow.mockResolvedValue({ work: [] })
  update.install()
  await vi.waitFor(() => expect(engine.quitAndInstall).toHaveBeenCalledWith(true, true))
})
