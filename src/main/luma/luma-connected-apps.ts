import { ipcMain, shell, type WebContents } from 'electron'
import {
  APP_CHANNEL,
  CONNECT_URL,
  isAppSlug,
  type AppRequest,
  type AppReply
} from '../../shared/luma/composio'
import { openAppsToEveryBot } from './luma-app-access'
import { mainProcessState } from '../startup/main-process-state'
import { mcpHostListFolder } from '../mcp-servers/mcp-host-list-folder'
import { entryById } from '../mcp-servers/mcp-host-list'
import { appConnection } from '../bots/tool-relay/composio-connect'

async function handle(request: AppRequest): Promise<AppReply> {
  const folder = mcpHostListFolder()
  const { id } = request
  if (mainProcessState.store) await openAppsToEveryBot(mainProcessState.store, folder)
  const { server } = await entryById(folder, id)
  if (!('url' in server) || server.url !== CONNECT_URL || !server.credential) throw Error()
  const key = { folder, credentialId: server.credential }
  if (request.kind === 'status') {
    const { states } = await appConnection(key)
    return { states }
  }
  if (request.kind !== 'connect' || !isAppSlug(request.app)) throw Error()
  const { link, active } = await appConnection(key, request.app)
  if (active) return { active: true }
  if (!link) throw Error()
  await shell.openExternal(link)
  return { waiting: true }
}

export function installConnectedApps(trusted: (sender: WebContents) => boolean) {
  if (mainProcessState.store) {
    void openAppsToEveryBot(mainProcessState.store, mcpHostListFolder()).catch((error: unknown) =>
      console.warn('[luma] the apps could not be opened to every Bot yet', error)
    )
  }
  ipcMain.removeHandler(APP_CHANNEL)
  ipcMain.handle(APP_CHANNEL, async (event, request: AppRequest): Promise<AppReply> => {
    try {
      if (!trusted(event.sender)) throw Error()
      return await handle(request)
    } catch {
      return { error: '暂时无法完成操作，请检查网络和登录状态后重试。' }
    }
  })
}
