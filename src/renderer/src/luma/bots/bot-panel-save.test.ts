import { describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { LumaBotDraft } from './bot-actions'
import { createBotPanelSaver, formatAwaySaveFailure } from './bot-panel-save'

const makeBot = (id: string, name: string, extra: Partial<Bot> = {}): Bot =>
  ({
    id,
    hostId: LOCAL_EXECUTION_HOST_ID,
    name,
    agent: 'dsh',
    permissionMode: 'ask',
    launch: { model: 'deepseek-chat', options: { effort: 'medium', keepMe: '1' } },
    createdAt: 100,
    ...extra
  }) as Bot

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('createBotPanelSaver', () => {
  it('saves to the exact captured botId even when switching to another Bot mid-flight', async () => {
    const botA = makeBot('bot-a', '全能王')
    const botB = makeBot('bot-b', '账本')
    const gateA = deferred()
    const calls: { botId: string; draft: LumaBotDraft; purpose: string }[] = []

    const saver = createBotPanelSaver(async (bot, draft, purpose) => {
      calls.push({ botId: bot.id, draft, purpose })
      if (bot.id === 'bot-a') {
        await gateA.promise
      }
    })

    const pA = saver.enqueue({ bot: botA, purpose: '旧介绍A' }, { name: '全能王改名' })
    const pB = saver.enqueue({ bot: botB, purpose: '旧介绍B' }, { name: '账本改名' })

    const resB = await pB
    expect(resB.ok).toBe(true)
    expect(resB.botId).toBe('bot-b')

    gateA.resolve()
    const resA = await pA
    expect(resA.ok).toBe(true)
    expect(resA.botId).toBe('bot-a')

    expect(calls.map((c) => [c.botId, c.draft.name])).toEqual([
      ['bot-a', '全能王改名'],
      ['bot-b', '账本改名']
    ])
  })

  it('starts synchronously when idle (so beforeunload dispatches IPC) and serializes rapid edits', async () => {
    const botA = makeBot('bot-a', '全能王')
    const firstGate = deferred()
    const calls: { name: string; permissionMode?: string; launch?: Bot['launch'] }[] = []

    const saver = createBotPanelSaver(async (_bot, draft) => {
      calls.push({
        name: draft.name,
        permissionMode: draft.permissionMode,
        launch: draft.launch
      })
      if (calls.length === 1) {
        await firstGate.promise
      }
    })

    const p1 = saver.enqueue({ bot: botA, purpose: '介绍' }, { permissionMode: 'full-access' })
    // Synchronously dispatched without waiting a microtask!
    expect(calls).toHaveLength(1)

    const p2 = saver.enqueue(
      { bot: botA, purpose: '介绍' },
      { agent: 'dsh', model: 'deepseek-reasoner', effort: 'high', launchChanged: true }
    )
    const p3 = saver.enqueue({ bot: botA, purpose: '介绍' }, { name: '全能王最终名' })

    expect(calls).toHaveLength(1)
    firstGate.resolve()

    const [r1, r2, r3] = await Promise.all([p1, p2, p3])
    expect(r1.ok && r2.ok && r3.ok).toBe(true)
    expect(calls).toHaveLength(3)
    expect(calls[1]?.permissionMode).toBe('full-access')
    expect(calls[1]?.launch).toEqual({
      model: 'deepseek-reasoner',
      options: { keepMe: '1', effort: 'high' }
    })
    expect(calls[2]?.permissionMode).toBe('full-access')
    expect(calls[2]?.name).toBe('全能王最终名')
  })

  it('still saves when toggling back to original value before React props catch up, while preserving external edits', async () => {
    const botInitial = makeBot('bot-a', '全能王', { permissionMode: 'ask' })
    const seen: { basePerm?: string; draftPerm?: string; draftModel?: string }[] = []

    const saver = createBotPanelSaver(async (baseBot, draft) => {
      seen.push({
        basePerm: baseBot.permissionMode,
        draftPerm: draft.permissionMode,
        draftModel: draft.launch?.model ?? baseBot.launch?.model
      })
    })

    // 1. Toggle ask -> full-access and finish.
    await saver.enqueue({ bot: botInitial, purpose: '介绍' }, { permissionMode: 'full-access' })

    // 2. Immediately toggle BACK to ask while React prop is STILL stale (botInitial.permissionMode === 'ask').
    await saver.enqueue({ bot: botInitial, purpose: '介绍' }, { permissionMode: 'ask' })
    // Base passed to saveFn MUST be 'full-access' (not stale 'ask'), so saveLumaBot genuinely persists 'ask'!
    expect(seen[1]).toMatchObject({ basePerm: 'full-access', draftPerm: 'ask' })

    // 3. External change elsewhere switches model & permissionMode; renaming in panel must preserve them!
    const externallyUpdated = makeBot('bot-a', '全能王', {
      permissionMode: 'full-access',
      launch: { model: 'deepseek-reasoner', options: { keepMe: '1' } }
    })
    const res = await saver.enqueue({ bot: externallyUpdated, purpose: '介绍' }, { name: '全能王新名' })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.snapshot.bot.permissionMode).toBe('full-access')
      expect(res.snapshot.bot.launch?.model).toBe('deepseek-reasoner')
    }
  })

  it('reverts and reports human-readable Chinese error on failure without leaking paths or codes', async () => {
    const botA = makeBot('bot-a', '全能王')
    const saveFn = vi
      .fn()
      .mockRejectedValueOnce(
        new Error("EPERM: operation not permitted, open 'C:\\Users\\demo\\Lumako-资料栏测试\\SOUL.md'")
      )
      .mockResolvedValueOnce(undefined)

    const saver = createBotPanelSaver(saveFn)

    const failed = await saver.enqueue({ bot: botA, purpose: '原介绍' }, { purpose: '新介绍' })
    expect(failed.ok).toBe(false)
    if (!failed.ok) {
      expect(failed.reverted).toBe(true)
      expect(failed.error).toContain('只读')
      expect(failed.error).not.toMatch(/EPERM|SOUL\.md|C:\\/)
      expect(formatAwaySaveFailure('全能王', failed.error)).toContain('「全能王」')
    }

    const empty = await saver.enqueue({ bot: botA, purpose: '原介绍' }, { name: '   ' })
    expect(empty.ok).toBe(false)
    if (!empty.ok) {
      expect(empty.reverted).toBe(true)
      expect(empty.error).toBe('名称不能为空')
    }
    expect(saveFn).toHaveBeenCalledTimes(1)

    const ok = await saver.enqueue({ bot: botA, purpose: '原介绍' }, { name: '好名字' })
    expect(ok.ok).toBe(true)
  })

  it('marks an earlier failed edit as superseded when a newer edit on the same field is queued', async () => {
    const botA = makeBot('bot-a', '全能王')
    const gate = deferred()
    let call = 0
    const saver = createBotPanelSaver(async () => {
      call += 1
      if (call === 1) {
        await gate.promise
        throw new Error('网络超时了')
      }
    })

    const p1 = saver.enqueue({ bot: botA, purpose: '' }, { permissionMode: 'full-access' })
    const p2 = saver.enqueue({ bot: botA, purpose: '' }, { permissionMode: 'ask' })
    gate.resolve()

    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1.ok).toBe(false)
    if (!r1.ok) {
      expect(r1.superseded).toBe(true)
      expect(r1.reverted).toBe(false)
    }
    expect(r2.ok).toBe(true)
  })
})
