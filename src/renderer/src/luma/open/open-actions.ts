// 打开网页、文件、相册、终端的统一入口。聊天、搜索和以后的功能页都从这里打开东西。
import { toast } from 'sonner'
import { userNamedFileAccess } from '@/lib/files/access/local-file-access'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../shared/bot-types'
import { MAX_FILE_RANGE_READ_BYTES } from '../../../../shared/file-content/file-range-read'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { pickProgramFor } from '../backend/luma-calls'
import { lumaError } from '../bots/bot-actions'
import { lumaFileRuns, lumaPreview } from './file-kinds'
import { dropFromArea, readLumaOpen, showInArea, type LumaOpenItem } from './open-area'

/** Where something is opened for: a bot's own area. */
export type LumaPlace = { home: string; hostId: ExecutionHostId; botId?: string }

export const placeOf = (bot: Pick<Bot, 'hostId' | 'folderWorkspaceId'> & { id?: string }): LumaPlace => ({
  ...(bot.id ? { botId: bot.id } : {}),
  home: folderWorkspaceKey(bot.folderWorkspaceId),
  hostId: bot.hostId
})

const webTabs = (home: string) => useAppStore.getState().browserTabsByWorktree[home] ?? []

export function showLumaWebTab(home: string, tabId: string): void {
  showInArea(home, { kind: 'web', key: `web:${tabId}`, tabId })
}

export function openLumaWeb({ home }: LumaPlace, url: string): void {
  const open = readLumaOpen().areas.get(home)?.items ?? []
  const same = webTabs(home).find(
    (tab) => tab.url === url && open.some((item) => item.kind === 'web' && item.tabId === tab.id)
  )
  const tab = same ?? appStoreActions.createBrowserTab(home, url, { activate: false })
  showLumaWebTab(home, tab.id)
}

/** The owner's own browser, outside Luma. */
export function openOutside(url: string): void {
  void window.api.shell.openUrl(url).catch(lumaError)
}

export function copyWords(text: string, said = '已复制'): void {
  void window.api.ui.writeClipboardText(text).then(() => toast.success(said), lumaError)
}

export const fileThere = (path: string): Promise<boolean> =>
  window.api.shell.pathExists(path).catch(() => true)

/** The computer's own program for this file, on the owner's press only. */
export async function openWithProgram(path: string, hostId: ExecutionHostId): Promise<void> {
  if (lumaFileRuns(path)) {
    await openFolderOf(path, hostId)
    return
  }
  const opened = await window.api.shell.openFilePath(path, hostId).catch(() => false)
  if (!opened) {
    toast.error('无法打开文件，请检查是否已安装对应程序。')
  }
}

/** Windows asks which program to use. */
export function openWithOther(path: string): void {
  void pickProgramFor(path).catch(lumaError)
}

export async function openFolderOf(path: string, hostId: ExecutionHostId): Promise<void> {
  const shown = await window.api.shell.openInFileManager(path, hostId).catch(() => null)
  if (!shown?.ok) {
    toast.error('无法打开文件夹，请检查路径和权限。')
  }
}

const fileUrl = (path: string): string =>
  `file:///${path
    .replaceAll('\\', '/')
    .replace(/^\/+/, '')
    .split('/')
    .map((part, at) => (at === 0 && /^[a-z]:$/i.test(part) ? part : encodeURIComponent(part)))
    .join('/')}`

/** Always here, beside the chat: what can't be shown says so, and no other program opens by itself. */
export function openLumaFile(place: LumaPlace, path: string): void {
  if (lumaPreview(path) === 'page') {
    openLumaWeb(place, fileUrl(path))
  } else {
    showInArea(place.home, { kind: 'file', key: `file:${path.toLowerCase()}`, path })
  }
}

export function openLumaAlbum({ home }: LumaPlace, title: string, paths: readonly string[]): void {
  showInArea(home, { kind: 'album', key: `album:${paths.join('|')}`, title, paths })
}

export function openLumaTerminal({ home }: LumaPlace): void {
  const known = readLumaOpen().areas.get(home)?.items.find((item) => item.kind === 'terminal')
  if (known) {
    showInArea(home, known)
    return
  }
  const tab = appStoreActions.createTab(home, undefined, undefined, {
    activate: false,
    recordInteraction: false
  })
  showInArea(home, { kind: 'terminal', key: `terminal:${tab.id}`, tabId: tab.id })
}

/** Takes one thing off the area and ends what kept it alive. */
export function closeInArea(home: string, item: LumaOpenItem): void {
  dropFromArea(home, item.key)
  if (item.kind === 'web') {
    appStoreActions.closeBrowserTab(item.tabId, { preserveWorktreeSelection: true })
  } else if (item.kind === 'terminal') {
    appStoreActions.closeTab(item.tabId, { recordInteraction: false, reason: 'cleanup' })
  }
}

export function closeArea(home: string): void {
  for (const item of readLumaOpen().areas.get(home)?.items ?? []) {
    closeInArea(home, item)
  }
}

/** The most one read may ask for. */
const CHUNK = MAX_FILE_RANGE_READ_BYTES

/** A copy wherever the owner picks, read and written piece by piece so size never matters. */
export async function saveLumaCopy(path: string): Promise<void> {
  const name = path.split(/[\\/]/).pop() ?? 'file'
  let transferId: string | null = null
  try {
    const started = await window.api.fs.startDownloadedFile({ suggestedName: name })
    if (started.canceled) {
      return
    }
    transferId = started.transferId
    for (let offset = 0; ; ) {
      const piece = await window.api.fs.readFileChunk({ filePath: path, access: userNamedFileAccess(), offset, length: CHUNK })
      if (piece.bytesRead > 0) {
        await window.api.fs.appendDownloadedFileChunk({
          transferId,
          contentBase64: piece.contentBase64
        })
      }
      offset += piece.bytesRead
      if (piece.eof || piece.bytesRead === 0) {
        break
      }
    }
    await window.api.fs.finishDownloadedFile({ transferId })
    toast.success('已保存')
  } catch (error) {
    if (transferId) {
      await window.api.fs.cancelDownloadedFile({ transferId }).catch(() => {})
    }
    lumaError(error)
  }
}
