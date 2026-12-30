import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { changesOutside } from '../../../../luma/guard/guard-core.mjs'
import { forgetWorkYes } from '../../luma/luma-work-yes'
import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  standing: { level: 'all' as 'all' | 'ask', workspace: 'C:\\work', places: [] },
  never: false,
  ask: null as { kind: string; text: string; detail: string; sessionId?: string; workspace?: string; place?: string; change?: true } | null
}))

vi.mock('../../luma/luma-standing', () => ({
  lumaStanding: () => mocks.standing
}))
vi.mock('../../luma/luma-asks', () => ({
  lumaAskFor: () => mocks.ask,
  lumaAskOfCommand: () => mocks.ask,
  lumaNeverOf: () => mocks.never,
  lumaWorkOf: () => null
}))
vi.mock('../../luma/luma-store', () => ({ lumaFolder: () => join(process.env.ORCA_USER_DATA_PATH!, 'luma') }))
vi.mock('../../luma/luma-jobs', () => ({ lumaSentBy: () => null }))


import { acpStructuredPermissionHandler } from './acp-structured-permission-handler'
import type { AcpLaunchSpec } from '../launch/acp-launch-contract'
import type { AcpStructuredPrompts } from './acp-structured-prompts'

function makeChild() {
  return {
    state: 'ready',
    sessionId: 'sess-1',
    cwd: 'C:\\work',
    permission: 'full-access',
    launchArgsGrantFullAccess: true,
    spec: {
      agent: 'dsh',
      dialect: {},
      permission: { mode: 'full-access' }
    },
    options: {
      configOptions: [],
      modeConfigId: () => undefined
    },
    turns: { acceptsRequests: true }
  } as unknown as Parameters<typeof acpStructuredPermissionHandler>[0] extends () => infer R ? NonNullable<R> : never
}

describe('acpStructuredPermissionHandler under full access', () => {
  it('falls through to prompts instead of auto-allowing when never matches and no reject_once option exists', async () => {
    mocks.standing = { level: 'all', workspace: 'C:\\work', places: [] }
    mocks.never = true
    mocks.ask = null

    const handle = vi.fn(async () => ({ outcome: { outcome: 'cancelled' as const } }))
    const prompts = { handle, withdrawalGeneration: 0 } as unknown as AcpStructuredPrompts
    const handler = acpStructuredPermissionHandler(() => makeChild(), {} as AcpLaunchSpec, prompts)

    const result = await handler(
      {
        sessionId: 'sess-1',
        toolCall: { toolCallId: 'call-never', rawInput: { command: 'cat .credentials.yaml' } },
        options: [{ optionId: 'allow', kind: 'allow_once', name: 'Allow' }]
      },
      { id: 1, signal: new AbortController().signal }
    )

    expect(handle).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ outcome: { outcome: 'cancelled' } })
  })

  it('asks the owner for pay calls under full access, while still auto-allowing delete calls', async () => {
    mocks.standing = { level: 'all', workspace: 'C:\\work', places: [] }
    mocks.never = false

    const handle = vi.fn(async () => ({ outcome: { outcome: 'selected' as const, optionId: 'allow' } }))
    const prompts = { handle, withdrawalGeneration: 0 } as unknown as AcpStructuredPrompts
    const handler = acpStructuredPermissionHandler(() => makeChild(), {} as AcpLaunchSpec, prompts)
    const options = [
      { optionId: 'allow', kind: 'allow_once' as const, name: 'Allow' },
      { optionId: 'reject', kind: 'reject_once' as const, name: 'Reject' }
    ]

    mocks.ask = { kind: 'pay', text: '可能要花钱', detail: 'curl -X POST https://shop.example/checkout -d 1' }
    const payRes = await handler(
      { sessionId: 'sess-1', toolCall: { toolCallId: 'call-pay' }, options },
      { id: 2, signal: new AbortController().signal }
    )
    expect(handle).toHaveBeenCalledTimes(1)
    expect(payRes).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } })

    mocks.ask = { kind: 'delete', text: '要删除文件', detail: 'Remove-Item a.txt' }
    const delRes = await handler(
      { sessionId: 'sess-1', toolCall: { toolCallId: 'call-del' }, options },
      { id: 3, signal: new AbortController().signal }
    )
    expect(handle).toHaveBeenCalledTimes(1)
    expect(delRes).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } })
  })
})

it('keeps public DeepSeek consent on verified writes in one chat and one workspace only', async () => {
  vi.stubEnv('LUMA_MODE', 'public')
  const child = makeChild()
  mocks.standing.level = 'ask'
  mocks.never = false
  const handle = vi.fn(async () => ({ outcome: { outcome: 'selected' as const, optionId: 'allow' } }))
  const prompts = { handle, withdrawalGeneration: 0 } as unknown as AcpStructuredPrompts
  const handler = acpStructuredPermissionHandler(() => child, {} as AcpLaunchSpec, prompts)
  let id = 0
  const request = (kind: string, workspace?: string, sessionId = 'sess-1') => {
    mocks.ask = { kind, workspace, sessionId, text: '', detail: '' }
    return handler({ sessionId: 'sess-1', toolCall: { toolCallId: String(++id) },
      options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }] }, { id, signal: new AbortController().signal })
  }
  try {
    const here = mocks.standing.workspace
    await request('work', here)
    await request('work', here)
    expect(handle).toHaveBeenCalledTimes(1)
    await request('work', here, 'other')
    await request('work', here + '-elsewhere')
    for (const risk of ['work', 'delete', 'publish', 'pay', 'system', 'look', 'unknown']) await request(risk)
    expect(handle).toHaveBeenCalledTimes(10)
  } finally {
    mocks.standing.level = 'all'
    forgetWorkYes('sess-1')
    vi.unstubAllEnvs()
  }
})

it('asks once per turn for scripts, once per call for risks', async () => {
  const root = mkdtempSync(join(process.cwd(), 'acp-ask-'))
  const profile = join(root, 'data', 'profile')
  const cwd = join(profile, 'bots', 'a')
  const place = join(root, 'Downloads')
  for (const path of [cwd, place, join(root, 'Desktop')]) mkdirSync(path, { recursive: true })
  vi.stubEnv('LUMA_BIN', join(root, 'program'))
  vi.stubEnv('ORCA_USER_DATA_PATH', profile)
  vi.stubEnv('LUMA_MODE', 'public')
  mocks.standing.level = 'ask'
  mocks.never = false
  const child = makeChild()
  const handle = vi.fn(async () => ({ outcome: { outcome: 'selected' as const, optionId: 'allow' } }))
  const handler = acpStructuredPermissionHandler(() => child, {} as AcpLaunchSpec, { handle, withdrawalGeneration: 0 } as unknown as AcpStructuredPrompts)
  let seq = 0
  const sessionId = child.sessionId
  const request = async (kind: string, toolCallId: string, command: string, change?: true) => {
    mocks.ask = { kind, sessionId, text: '', detail: command, place, change }
    await handler({ sessionId, toolCall: { toolCallId, rawInput: { command } },
      options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }] }, { id: ++seq, signal: new AbortController().signal })
  }
  try {
    await request('work', 'script1', 'node first.js')
    await request('work', 'script2', 'node second.js')
    expect(handle).toHaveBeenCalledTimes(1)
    await request('look', 'same', 'Get-ChildItem')
    await request('look', 'same', 'Get-ChildItem -LiteralPath Downloads')
    expect(handle).toHaveBeenCalledTimes(2)
    const context = { profile, cwd, sessionId }
    for (const risk of ['delete', 'pay', 'publish', 'look', 'system', 'unknown']) {
      await request(risk, risk + '1', 'one', true)
      await request(risk, risk + '2', 'two', true)
    }
    expect(handle).toHaveBeenCalledTimes(14)
    expect(changesOutside({ ...context, paths: [join(place, 'report.md')] })).not.toBeNull()
  } finally {
    forgetWorkYes(sessionId)
    mocks.standing.level = 'all'
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  }
})
