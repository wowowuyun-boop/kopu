import type { BrowserWindow } from 'electron'
import type {
  InstallReadiness,
  LinuxPackageInstallInstructions,
  QuitAndInstallAdmission,
  UpdateCheckOptions,
  UpdateStatus
} from '../../shared/updater/update-status-types'
import type {
  RemoteServerUpdateInstallOptions,
  RemoteServerUpdateInstallResult,
  RemoteServerUpdaterSnapshot,
  RemoteServerUpdateSupport
} from '../../shared/remote-runtime/host-catalog/remote-server-update'
import type { ReleaseBuild, ReleaseChannel } from '../../shared/updater/release-channel'
import type { ReleaseBuildListOptions } from './releases/updater-release-build-cache'
import { UpdaterSetup, type UpdaterSetupOptions } from './lifecycle/updater-setup'
import type { UpdateInstallMode } from './lifecycle/updater-state'
import { setDesktopReportUpdateStatus } from '../orca-profiles/cloud-auth/desktop-client-report'
import { registerUpdaterService } from './updater-service-slot'

import { publicFeed, setupLumaUpdate } from './luma-update'

const updater = new UpdaterSetup()
let lumako: ReturnType<typeof setupLumaUpdate> | undefined
setDesktopReportUpdateStatus(() => updater.getUpdateStatus())
registerUpdaterService({
  getUpdateStatus,
  isQuittingForUpdate: () => updater.isQuittingForUpdate(),
  isNativeUpdateInstallUnderWay: () => updater.isNativeUpdateInstallUnderWay(),
  applyTeamPolicyBeforeQuit: () => updater.applyTeamPolicyBeforeQuit(),
  applyAutomaticUpdatesSetting: () => updater.applyAutomaticUpdatesSetting()
})

export function resolveUpdateInstallMode(isServeMode: boolean): UpdateInstallMode {
  return updater.resolveUpdateInstallMode(isServeMode)
}

export function getUpdateStatus(): UpdateStatus {
  return lumako?.status() ?? updater.getUpdateStatus()
}

export function getRemoteServerUpdateSupport(): RemoteServerUpdateSupport {
  return updater.getRemoteServerUpdateSupport()
}

export function getRemoteServerUpdaterSnapshot(runtimeId: string): RemoteServerUpdaterSnapshot {
  return updater.getRemoteServerUpdaterSnapshot(runtimeId)
}

export function checkForRemoteServerUpdate(
  runtimeId: string,
  options?: UpdateCheckOptions
): RemoteServerUpdaterSnapshot {
  return updater.checkForRemoteServerUpdate(runtimeId, options)
}

export function downloadRemoteServerUpdate(runtimeId: string): RemoteServerUpdaterSnapshot {
  return updater.downloadRemoteServerUpdate(runtimeId)
}

export function installRemoteServerUpdate(
  runtimeId: string,
  options?: RemoteServerUpdateInstallOptions
): RemoteServerUpdateInstallResult {
  return updater.installRemoteServerUpdate(runtimeId, options)
}

export function checkForUpdates(): void {
  if (lumako) void lumako.check()
  else if (!process.env.LUMA_MODE) updater.checkForUpdates()
}

export function checkForUpdatesFromMenu(options?: UpdateCheckOptions): void {
  if (lumako) void lumako.check()
  else if (!process.env.LUMA_MODE) updater.checkForUpdatesFromMenu(options)
}

export function applyAutomaticUpdatesSetting(): void {
  if (!process.env.LUMA_MODE) updater.applyAutomaticUpdatesSetting()
}

export function downloadUpdate(): void {
  if (lumako) void lumako.download()
  else if (!process.env.LUMA_MODE) updater.downloadUpdate()
}

export function quitAndInstall(): QuitAndInstallAdmission {
  if (process.env.LUMA_MODE) return lumako?.install() ?? { accepted: false, reason: 'unsupported-install' }
  return updater.quitAndInstall('manual')
}

export function getInstallReadiness(expectedVersion?: string): InstallReadiness {
  return updater.getInstallReadiness(expectedVersion)
}

export function snoozeRequiredUpdate(): Promise<void> {
  return updater.snoozeRequiredUpdate()
}

export function isQuittingForUpdate(): boolean {
  return updater.isQuittingForUpdate()
}

export function isNativeUpdateInstallUnderWay(): boolean {
  return updater.isNativeUpdateInstallUnderWay()
}

export function applyTeamPolicyBeforeQuit(): void {
  updater.applyTeamPolicyBeforeQuit()
}

export async function getLinuxPackageInstallInstructions(): Promise<LinuxPackageInstallInstructions> {
  return updater.getLinuxPackageInstallInstructions()
}

export async function showLinuxPackage(): Promise<void> {
  return updater.showLinuxPackage()
}

export async function listAvailableReleaseBuilds(
  channel: ReleaseChannel,
  options?: ReleaseBuildListOptions
): Promise<ReleaseBuild[]> {
  return updater.listAvailableReleaseBuilds(channel, options)
}

export function dismissNudge(): void {
  updater.dismissNudge()
}

export function dismissAvailableUpdate(): void {
  updater.dismissAvailableUpdate()
}

export function setupAutoUpdater(
  mainWindow: BrowserWindow | null,
  opts?: UpdaterSetupOptions
): void {
  if (!process.env.LUMA_MODE) return updater.setupAutoUpdater(mainWindow, opts)
  const url = publicFeed(process.env.LUMA_MODE, process.env.LUMA_BIN)
  if (url && process.platform === 'win32') lumako ??= setupLumaUpdate(url, mainWindow, opts)
}
