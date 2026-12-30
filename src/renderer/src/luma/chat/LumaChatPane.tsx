import { useMemo } from 'react'
import { NativeChatComposerEditorOwner } from '@/components/native-chat/composer/editor/native-chat-composer-editor-owner'
import { NativeChatHostOutageOwner } from '@/components/native-chat/host-access/native-chat-host-outage-owner'
import { NativeChatPaneFileDropSurface } from '@/components/native-chat/attachments/intake/NativeChatPaneFileDropSurface'
import { NativeChatTabTranscriptScope } from '@/components/native-chat/native-chat-transcript-scope'
import { NativeChatViewTabContext } from '@/components/native-chat/pane/ownership/native-chat-view-memory'
import { NativeChatPaneLifetime } from '@/components/native-chat/pane/ownership/native-chat-pane-lifetime'
import { selectFocusedChatTab } from '@/lib/focused-chat-workers'
import type { AppState } from '@/store/types'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import {
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useAppStore } from '@/store'
import { selectFolderWorkspaceOnHost } from '@/store/folder-workspaces/folder-workspace-record-index'
import type { Bot } from '../../../../shared/bot-types'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { LumaBlank } from './LumaBlank'
import { LumaChatSession } from './LumaChatSession'

/** The chat in front, else the last one that was: a page or terminal opened beside it never hides it. */
function selectChatTab(state: AppState, worktreeId: string): Tab | null {
  const focused = selectFocusedChatTab(state, worktreeId)
  if (focused) {
    return focused
  }
  const chats = state.unifiedTabsByWorktree[worktreeId]?.filter(isStructuredTab) ?? []
  const recent = state.groupsByWorktree[worktreeId]?.flatMap((group) => group.recentTabIds ?? [])
  return chats.toSorted((a, b) => (recent?.indexOf(b.id) ?? 0) - (recent?.indexOf(a.id) ?? 0))[0] ?? null
}

/** The chat this bot has open, drawn without any of the workspace's tabs or panes around it. */
export function LumaChatPane({ bot, visible }: { bot: Bot; visible: boolean }): React.JSX.Element {
  const worktreeId = folderWorkspaceKey(bot.folderWorkspaceId)
  const tab = useAppStore((state) => selectChatTab(state, worktreeId))
  const owner = useAppStore((state) => (tab ? structuredAgentSessionOwnerForTab(state, tab) : null))
  const target = useMemo(() => structuredAgentSessionTargetForHost(owner), [owner])
  const folder = useAppStore(
    (state) =>
      selectFolderWorkspaceOnHost(state, bot.folderWorkspaceId, bot.hostId)?.folderPath ?? null
  )
  const viewTab = useMemo(
    () =>
      tab
        ? { tabId: tab.id, worktreeId: tab.worktreeId, conversation: `${owner}:${tab.entityId}` }
        : null,
    [tab, owner]
  )
  if (!tab?.agentSessionAgent || !target || !viewTab) {
    return <LumaBlank bot={bot} state="loading" />
  }
  const pane = {
    tabId: tab.id,
    groupId: tab.groupId,
    sessionId: tab.entityId,
    agent: tab.agentSessionAgent,
    target,
    isVisible: visible,
    isFocusedGroup: visible
  }
  return (
    <NativeChatViewTabContext value={viewTab}>
      <NativeChatPaneLifetime key={viewTab.conversation} isVisible={visible}>
        <NativeChatHostOutageOwner target={target}>
          <NativeChatComposerEditorOwner>
            <NativeChatPaneFileDropSurface className="lm-chat-surface">
              <NativeChatTabTranscriptScope
                tabId={tab.id}
                isVisible={visible}
                sessionId={tab.entityId}
                target={target}
              >
                <LumaChatSession {...pane} bot={bot} folder={folder} />
              </NativeChatTabTranscriptScope>
            </NativeChatPaneFileDropSurface>
          </NativeChatComposerEditorOwner>
        </NativeChatHostOutageOwner>
      </NativeChatPaneLifetime>
    </NativeChatViewTabContext>
  )
}
