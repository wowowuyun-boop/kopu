import { describe, expect, it } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { LumaBotLine } from '../bots/bot-lines'
import type { LumaPin } from '../state/pins'
import { arrangeLumaBots, listUnpinnedBots } from './luma-list'

const makeBot = (id: string, name: string, createdAt: number): Bot =>
  ({
    id,
    hostId: LOCAL_EXECUTION_HOST_ID,
    name,
    createdAt
  }) as Bot

describe('listUnpinnedBots', () => {
  const king = makeBot('bot-king', '全能王', 100)
  const ledger = makeBot('bot-ledger', '账本', 200)
  const sprout = makeBot('bot-sprout', '小禾', 300)
  const trans = makeBot('bot-trans', '翻译', 400)
  const ink = makeBot('bot-ink', '小墨', 500)
  const bots = [king, ledger, sprout, trans, ink]
  const emptyLines = new Map<string, LumaBotLine>()

  it('excludes pinned bots from the 「全部」 list', () => {
    const pins: LumaPin[] = [
      { kind: 'bot', hostId: LOCAL_EXECUTION_HOST_ID, id: king.id },
      { kind: 'bot', hostId: LOCAL_EXECUTION_HOST_ID, id: ledger.id }
    ]
    const { pinned, all } = arrangeLumaBots(bots, pins, emptyLines)
    const { listed, allPinnedInGroup } = listUnpinnedBots(all, pinned, undefined)
    expect(pinned.map((entry) => entry.bot.id)).toEqual([king.id, ledger.id])
    expect(listed.map((bot) => bot.id)).toEqual([ink.id, trans.id, sprout.id])
    expect(allPinnedInGroup).toBe(false)
  })

  it('excludes pinned bots from a group and returns them after unpinning', () => {
    const group = { bots: [king.id, trans.id] }
    const pinnedFirst = arrangeLumaBots(
      bots,
      [{ kind: 'bot', hostId: LOCAL_EXECUTION_HOST_ID, id: king.id }],
      emptyLines
    )
    expect(listUnpinnedBots(pinnedFirst.all, pinnedFirst.pinned, group)).toEqual({
      listed: [trans],
      allPinnedInGroup: false
    })

    const unpinned = arrangeLumaBots(bots, [], emptyLines)
    expect(listUnpinnedBots(unpinned.all, unpinned.pinned, group).listed.map((b) => b.id)).toEqual([
      trans.id,
      king.id
    ])
  })

  it('flags when every bot in a group is pinned, distinct from a truly empty group', () => {
    const pins: LumaPin[] = [
      { kind: 'bot', hostId: LOCAL_EXECUTION_HOST_ID, id: king.id },
      { kind: 'bot', hostId: LOCAL_EXECUTION_HOST_ID, id: ledger.id }
    ]
    const { pinned, all } = arrangeLumaBots(bots, pins, emptyLines)

    expect(listUnpinnedBots(all, pinned, { bots: [king.id, ledger.id] })).toEqual({
      listed: [],
      allPinnedInGroup: true
    })
    expect(listUnpinnedBots(all, pinned, { bots: [] })).toEqual({
      listed: [],
      allPinnedInGroup: false
    })
  })
})
