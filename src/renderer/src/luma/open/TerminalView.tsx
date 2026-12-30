import { Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '@/store'
import { selectFolderWorkspaceOnHost } from '@/store/folder-workspaces/folder-workspace-record-index'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { closeInArea, type LumaPlace } from './open-actions'

const TerminalPane = lazy(() => import('@/components/terminal-pane/TerminalPane'))

export function TerminalView({
  place,
  tabId,
  active
}: {
  place: LumaPlace
  tabId: string
  active: boolean
}): React.JSX.Element | null {
  const folder = useAppStore((state) => {
    const scope = parseWorkspaceKey(place.home)
    return scope?.type === 'folder'
      ? (selectFolderWorkspaceOnHost(state, scope.folderWorkspaceId, place.hostId)?.folderPath ??
          null)
      : null
  })
  const alive = useAppStore((state) =>
    state.tabsByWorktree[place.home]?.some((tab) => tab.id === tabId)
  )
  const close = (): void =>
    closeInArea(place.home, { kind: 'terminal', key: `terminal:${tabId}`, tabId })
  return folder && alive ? (
    <div className="lm-terminal">
      <Suspense fallback={null}>
        <TerminalPane
          tabId={tabId}
          worktreeId={place.home}
          cwd={folder}
          isActive={active}
          isVisible={active}
          showSplitButton={false}
          onPtyExit={close}
          onCloseTab={close}
        />
      </Suspense>
    </div>
  ) : null
}
