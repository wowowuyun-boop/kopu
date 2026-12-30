import { useEffect } from 'react'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { openBotHomeTab } from '@/lib/bot-catalog'
import type { Bot } from '../../../../shared/bot-types'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'

/** The bot whose page the window is on. With none (a first start, or its bot was deleted), the first
 *  of the list opens, so the window never rests on one of the old workspaces. */
export function useLumaCurrentBot(bots: readonly Bot[], first: Bot | null): Bot | null {
  const activeWorktreeId = useAppStoreKey('activeWorktreeId')
  const ready = useAppStoreFields(
    ['workspaceSessionReady', 'persistedUIReady'],
    (state) => state.workspaceSessionReady && state.persistedUIReady
  )
  const current =
    bots.find((bot) => folderWorkspaceKey(bot.folderWorkspaceId) === activeWorktreeId) ?? null
  const fallback = ready && !current ? first : null
  useEffect(() => {
    if (fallback) {
      void openBotHomeTab(fallback).catch((error: unknown) =>
        console.error('Failed to open the first bot:', error)
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once per bot, not per new record
  }, [fallback?.id, fallback?.hostId])
  return current
}
