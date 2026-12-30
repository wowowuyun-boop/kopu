// 一个 Bot 的工作区和权限：输入框下面那一行、资料栏里，读的是同一份，改的也是同一份。
import { useMemo } from 'react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { LumaLevel, LumaPlace, LumaPlaceMoved } from '../../../../shared/luma/workspace'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { readBook } from '../backend/book-calls'
import { LUMA_HOME } from '../backend/luma-calls'
import { useLumaFeed } from '../backend/luma-feed'
import { lumaError } from '../bots/bot-actions'
import type { LumaMenuItem } from '../shell/LumaMenu'
import { LEVEL_WORDS } from './level-words'

const move = (botId: string, path: string | null, sure = false): Promise<LumaPlaceMoved> =>
  callRuntimeRpc<LumaPlaceMoved>(LUMA_HOME, 'luma.place.move', { botId, path, sure })

export type LumaPlaceControls = {
  place: LumaPlace | null
  folderItems: LumaMenuItem[]
  levelItems: LumaMenuItem[]
  pickLevel: (level: LumaLevel) => void
}

export function useLumaPlace(botId: string, botName: string): LumaPlaceControls {
  const params = useMemo(() => ({ botId }), [botId])
  const place = useLumaFeed<LumaPlace>(LUMA_HOME, 'luma.place.subscribe', params).value ?? null
  const confirm = useConfirmationDialog()

  const moveTo = async (path: string | null): Promise<void> => {
    try {
      let done = await move(botId, path)
      if (done.warning) {
        const sure = await confirm({
          title: '设为工作区？',
          description: `${done.warning}为保护个人文件，建议为 Bot 单独创建文件夹。`,
          confirmLabel: '确定',
          cancelLabel: '更换',
          initialFocus: 'cancel'
        })
        if (!sure) {
          return
        }
        done = await move(botId, path, true)
      }
      toast.success(
        done.place.waiting
          ? `${botName}将在当前任务完成后切换至「${done.place.name}」`
          : `工作区已更新，${botName}将使用「${done.place.name}」作为工作区`,
        { description: '原文件夹中的内容保持不变。' }
      )
    } catch (error) {
      lumaError(error)
    }
  }
  const choose = (): void =>
    void window.api.repos.pickFolder().then((path) => (path ? moveTo(path) : undefined), lumaError)

  const pickLevel = (level: LumaLevel): void =>
    void (async () => {
      if (level === place?.level) {
        return
      }
      await callRuntimeRpc(LUMA_HOME, 'luma.place.level', { botId, level })
      void readBook(botId)
    })().catch(lumaError)

  const path = place?.path
  return {
    place,
    folderItems: [
      ...(path && place?.state === 'ready'
        ? [{ label: '打开所在文件夹', icon: 'folder' as const, onPick: () => void window.api.shell.openInFileManager(path, LOCAL_EXECUTION_HOST_ID).catch(lumaError) }]
        : []),
      { label: place?.state === 'gone' ? '重新选择文件夹…' : '更换文件夹…', icon: 'open', onPick: choose },
      ...(place && (!place.usual || place.state === 'gone')
        ? [{ label: '恢复默认工作区', icon: 'again' as const, onPick: () => void moveTo(null) }]
        : [])
    ],
    levelItems: (['ask', 'work', 'all'] as const).map((level) => ({
      label: LEVEL_WORDS[level][0],
      on: place?.level === level,
      onPick: () => pickLevel(level)
    })),
    pickLevel
  }
}
