// 一个 Bot 的菜单：右键和「更多」是同一份，不用拖也什么都能做。
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { deleteConfirmedBot } from '@/components/bots/use-delete-bot'
import type { Bot } from '../../../../shared/bot-types'
import { lumaMade } from '../backend/book-calls'
import { openLumaBot, startLumaChat } from '../bots/bot-actions'
import { groupOf, placeInGroup, useLumaGroups } from '../state/groups'
import { openLumaPanel } from '../state/panel'
import { lumaPinKey, pinLuma, unpinLuma, type LumaPin } from '../state/pins'
import type { LumaPinned } from './luma-list'
import type { LumaMenuItem } from './LumaMenu'

export const pinOf = (bot: Bot): LumaPin => ({ kind: 'bot', hostId: bot.hostId, id: bot.id })

/** Asks first; true once the Bot is gone. */
export function useRemoveBot(): (bot: Bot) => Promise<boolean> {
  const confirm = useConfirmationDialog()
  return async (bot) => {
    const sure = await confirm({
      title: `删除「${bot.name}」？`,
      description: '此处的对话将被移除，已生成的文件会保留在本机。',
      confirmLabel: '删除',
      confirmVariant: 'destructive'
    })
    if (sure) {
      await lumaMade.keepByBot(bot.id).catch(() => undefined)
    }
    const gone = sure && (await deleteConfirmedBot(bot))
    if (gone) {
      unpinLuma(pinOf(bot))
    }
    return gone
  }
}

type MenuFor = (bot: Bot) => LumaMenuItem[]

/** `onNewGroup` null: there is no room to name one here. */
export function useBotMenu(pins: readonly LumaPinned[], onNewGroup: ((bot: Bot) => void) | null): MenuFor {
  const remove = useRemoveBot()
  const { groups } = useLumaGroups()
  return (bot) => {
    const pin = pinOf(bot)
    const at = pins.findIndex(({ key }) => key === lumaPinKey(pin))
    const mine = groupOf(groups, bot.id)
    return [
      at >= 0
        ? { label: '取消置顶', icon: 'pin', onPick: () => unpinLuma(pin) }
        : { label: '置顶', icon: 'pin', onPick: () => pinLuma(pin) },
      ...(at >= 0 && pins.length > 1
        ? ([
            {
              label: '前移',
              icon: 'left',
              disabled: at === 0,
              onPick: () => pinLuma(pin, pins[at - 1]?.key ?? null)
            },
            {
              label: '后移',
              icon: 'forward',
              disabled: at === pins.length - 1,
              onPick: () => pinLuma(pin, pins[at + 2]?.key ?? null)
            }
          ] satisfies LumaMenuItem[])
        : []),
      {
        label: '移到分组',
        icon: 'folder',
        items: [
          ...groups.map((group) => ({
            label: group.name,
            on: group === mine,
            onPick: () => void (group === mine ? undefined : placeInGroup(bot, group))
          })),
          ...(onNewGroup || mine ? (['line'] as const) : []),
          ...(onNewGroup ? [{ label: '新建分组', icon: 'plus' as const, onPick: () => onNewGroup(bot) }] : []),
          ...(mine
            ? [{ label: `移出「${mine.name}」`, icon: 'close' as const, onPick: () => void placeInGroup(bot, null) }]
            : [])
        ]
      },
      'line',
      {
        label: 'Bot 设置',
        icon: 'pen',
        onPick: () => {
          openLumaBot(bot)
          openLumaPanel()
        }
      },
      { label: '新对话', icon: 'chat', onPick: () => void startLumaChat(bot) },
      'line',
      { label: '删除', icon: 'bin', danger: true, onPick: () => void remove(bot) }
    ]
  }
}
