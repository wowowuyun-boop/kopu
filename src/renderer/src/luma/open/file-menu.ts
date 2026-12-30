import type { LumaMenuItem } from '../shell/LumaMenu'
import { useDefaultProgram } from './default-program'
import { lumaFileRuns } from './file-kinds'
import { openFolderOf, openWithProgram, saveLumaCopy, type LumaPlace } from './open-actions'

/** What else can be done with a file. The program is called by its name; with none there is no such line. */
export function useFileMenu(path: string | undefined, place: LumaPlace): LumaMenuItem[] {
  const program = useDefaultProgram(path && !lumaFileRuns(path) ? path : undefined)
  return path === undefined
    ? []
    : [
        ...(program ? [{ label: `用 ${program} 打开`, icon: 'screen' as const, onPick: () => void openWithProgram(path, place.hostId) }] : []),
        { label: '打开所在文件夹', icon: 'folder', onPick: () => void openFolderOf(path, place.hostId) },
        { label: '另存为', icon: 'save', onPick: () => void saveLumaCopy(path) }
      ]
}
