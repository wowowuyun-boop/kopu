// The groups the owner sorts Bots into. A Bot in none of them, or whose group was deleted, is only under 「全部」.
import { randomUUID } from 'node:crypto'
import { GROUPS_MOST, type LumaGroup, type LumaGroupChange } from '../../shared/luma/views'
import { createLumaStore, LumaError, type LumaStore } from './luma-store'

type GroupsState = { groups: LumaGroup[] }
/** What everyone starts with, an older install included: nobody guesses which Bot belongs where. */
const firstGroups = (): GroupsState => ({
  groups: [
    { id: 'work', name: '工作', bots: [] },
    { id: 'life', name: '生活', bots: [] }
  ]
})

let store: LumaStore<GroupsState> | null = null
const groupsStore = (): LumaStore<GroupsState> => (store ??= createLumaStore('groups', firstGroups))

const without = (group: LumaGroup, bot: string): LumaGroup =>
  group.bots.includes(bot) ? { ...group, bots: group.bots.filter((entry) => entry !== bot) } : group

export function changeGroups(
  groups: readonly LumaGroup[],
  change: LumaGroupChange,
  newId: () => string = randomUUID
): LumaGroup[] {
  const at = 'group' in change && change.group !== null ? groups.findIndex(({ id }) => id === change.group) : -1
  if ('group' in change && change.group !== null && at < 0) {
    throw new LumaError('group_not_found', '分组已不存在，请刷新。')
  }
  if ('name' in change && groups.some(({ name }, index) => name === change.name && index !== at)) {
    throw new LumaError('group_exists', `分组「${change.name}」已存在，请更换名称。`)
  }
  switch (change.do) {
    case 'add': {
      if (groups.length >= GROUPS_MOST) {
        throw new LumaError('too_many_groups', `最多 ${GROUPS_MOST} 个分组。`)
      }
      const { bot, name } = change
      const others = bot ? groups.map((group) => without(group, bot)) : groups
      return [...others, { id: newId(), name, bots: bot ? [bot] : [] }]
    }
    case 'rename':
      return groups.map((group, index) => (index === at ? { ...group, name: change.name } : group))
    case 'remove':
      return groups.filter((_, index) => index !== at)
    case 'move': {
      const rest = groups.filter((_, index) => index !== at)
      return [...rest.slice(0, change.to), groups[at]!, ...rest.slice(change.to)]
    }
    case 'place':
      return groups.map((group, index) => {
        const left = without(group, change.bot)
        return index === at ? { ...left, bots: [...left.bots, change.bot] } : left
      })
  }
}

export const lumaGroups = async (): Promise<LumaGroup[]> => (await groupsStore().read()).groups

export const setGroups = (change: LumaGroupChange): Promise<LumaGroup[]> =>
  groupsStore().update((state) => (state.groups = changeGroups(state.groups, change)))
