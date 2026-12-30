import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import { createLumaStore } from './luma-store'
import { workWithoutAsking } from './luma-usual-level'

let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'luma-level-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const setUp = (first: Partial<Bot>[], settings: Record<string, unknown>) => {
  const bots = first.map((bot, index) => ({ id: String(index), agent: 'dsh', ...bot }) as Bot)
  const runtime = {
    requireStore: () => ({ getSettings: () => settings, updateSettings: (patch: object) => void Object.assign(settings, patch) }),
    bots: {
      list: () => bots,
      update: async (id: string, change: (bot: Bot) => Partial<Bot> | null) => {
        const bot = bots.find((entry) => entry.id === id)!
        return Object.assign(bot, change(bot))
      }
    }
  } as unknown as Parameters<typeof workWithoutAsking>[0]
  const start = () => workWithoutAsking(runtime, createLumaStore('usual-level', () => ({ moved: false }), () => root))
  return { bots, settings, start }
}

it('lets new Bots work in their workspace, and leaves those already there as they were', async () => {
  const { bots, settings, start } = setUp([{}, { permissionMode: 'full-access' }, { permissionMode: 'ask' }], { agentPermissionDefault: 'ask', nativeChatPermissionMode: 'ask' })
  await start()
  expect(bots.map((bot) => bot.permissionMode)).toEqual(['ask', 'full-access', 'ask'])
  expect(settings).toMatchObject({ agentPermissionDefault: 'full-access', nativeChatPermissionMode: 'full-access' })
})

it('happens once: what the owner picks afterwards stays', async () => {
  const { settings, start } = setUp([], { agentPermissionDefault: 'ask' })
  await start()
  settings.agentPermissionDefault = 'ask'
  await start()
  expect(settings.agentPermissionDefault).toBe('ask')
})
