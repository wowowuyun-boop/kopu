// IPC handler for Kopu's direct GitHub Device Flow connection.
import { ipcMain, shell, type WebContents } from 'electron'
import {
  GITHUB_CHANNEL,
  githubFailureMessage,
  isAllowedGitHubUrl,
  type GitHubRequest,
  type GitHubStatus
} from '../../shared/luma/github'
import {
  cancelGitHubDeviceFlow,
  disconnectGitHub,
  githubDeviceFlowStatus,
  setGitHubDeviceFlowDeps,
  startGitHubDeviceFlow
} from '../bots/tool-oauth/github-device-flow'
import { lumaProxyDown, PROXY_DOWN_TEXT } from './luma-proxy-state'

async function openVerifiedGitHubUrl(url: string): Promise<void> {
  if (!isAllowedGitHubUrl(url)) {
    throw new Error('disallowed github url')
  }
  await shell.openExternal(url)
}

async function handle(request: GitHubRequest): Promise<GitHubStatus> {
  if (!request || typeof request !== 'object') {
    throw new Error('invalid request')
  }
  switch (request.kind) {
    case 'start':
      return startGitHubDeviceFlow({ openBrowser: request.openBrowser !== false })
    case 'status':
      return githubDeviceFlowStatus()
    case 'cancel':
      return cancelGitHubDeviceFlow()
    case 'disconnect':
      return disconnectGitHub()
    default:
      throw new Error('invalid request')
  }
}

export function installGitHubConnector(trusted: (sender: WebContents) => boolean): void {
  setGitHubDeviceFlowDeps({ openBrowser: openVerifiedGitHubUrl })
  ipcMain.removeHandler(GITHUB_CHANNEL)
  ipcMain.handle(GITHUB_CHANNEL, async (event, request: GitHubRequest): Promise<GitHubStatus> => {
    try {
      if (!trusted(event.sender)) {
        throw new Error('untrusted')
      }
      return await handle(request)
    } catch {
      return {
        state: 'failed',
        failure: 'unavailable',
        error: lumaProxyDown() ? PROXY_DOWN_TEXT : githubFailureMessage('unavailable')
      }
    }
  })
}
