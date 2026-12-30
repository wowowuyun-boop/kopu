import { describe, expect, it } from 'vitest'
import type { LumaGroup, LumaGroupChange } from '../../shared/luma/views'
import { changeGroups } from './luma-groups'

const start: LumaGroup[] = [
  { id: 'work', name: '工作', bots: ['a', 'b'] },
  { id: 'life', name: '生活', bots: ['c'] }
]
const after = (...changes: LumaGroupChange[]): string =>
  changes
    .reduce<LumaGroup[]>((groups, change) => changeGroups(groups, change, () => 'new'), start)
    .map(({ name, bots }) => `${name}:${bots.join('')}`)
    .join(' ')

describe('groups of Bots', () => {
  it('keeps a Bot in one group at most, and in none once taken out', () => {
    expect(after({ do: 'place', bot: 'a', group: 'life' })).toBe('工作:b 生活:ca')
    expect(after({ do: 'place', bot: 'a', group: null })).toBe('工作:b 生活:c')
    expect(after({ do: 'add', name: '团队', bot: 'c' })).toBe('工作:ab 生活: 团队:c')
  })

  it('renames, orders and deletes without losing any other group', () => {
    expect(after({ do: 'rename', group: 'life', name: '家里' }, { do: 'move', group: 'life', to: 0 })).toBe('家里:c 工作:ab')
    expect(after({ do: 'move', group: 'work', to: 1 })).toBe('生活:c 工作:ab')
    expect(after({ do: 'remove', group: 'work' })).toBe('生活:c')
  })

  it('keeps what a newer Lumako wrote on a group', () => {
    const newer = [{ ...start[0]!, quiet: true }]
    expect(changeGroups(newer, { do: 'place', bot: 'a', group: null })).toEqual([{ id: 'work', name: '工作', bots: ['b'], quiet: true }])
  })

  it('refuses a name already taken and a group that is gone', () => {
    expect(() => after({ do: 'add', name: '工作' })).toThrow('已存在')
    expect(() => after({ do: 'rename', group: 'life', name: '工作' })).toThrow('已存在')
    expect(() => after({ do: 'place', bot: 'a', group: 'gone' })).toThrow('不存在')
  })
})
