// 连上的应用所有 Bot 都能用：旧的开关记录一律清掉，新 Bot 也能用，新连上的从下一条消息起生效。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import { CONNECT_URL } from '../../shared/luma/composio'
import { newBotRecord } from '../bots/bot-new-record'
import { changeHostEntries, readHostEntries } from '../mcp-servers/mcp-host-list'
import { mcpServersForLaunch } from '../mcp-servers/mcp-host-list-launch'
import { sessionLaunchToolsChanged, sessionMcpLaunchTools } from '../mcp-servers/session-mcp-launch'
import { SessionMcpTools } from '../mcp-servers/session-mcp-tools'
import { openAppsToEveryBot } from './luma-app-access'

let root = ''
let folder = ''
let bots: Bot[] = []
const store = {
  getBots: () => bots,
  saveBot: (...saved: Bot[]) => {
    bots = bots.map((bot) => saved.find(({ id }) => id === bot.id) ?? bot)
  }
}
const bot = (id: string, hostMcpServers?: true): Bot =>
  ({ id, folderWorkspaceId: `ws-${id}`, folder: join(root, id), ...(hostMcpServers ? { hostMcpServers } : {}) }) as Bot

const OFF = { later: false, on: [] as string[], off: [] as string[] }
/** The list as an earlier version left it. */
const list = (...entries: { name: string; url: string; extras: Record<string, unknown> }[]): Promise<void> =>
  changeHostEntries(folder, () =>
    entries.map(({ name, url, extras }, at) => ({
      id: `entry-000${at}`,
      server: { name, url },
      extras: { id: `entry-000${at}`, ...extras }
    })) as never
  )
const notion = (workspaces = OFF) => ({ name: 'notion', url: 'https://mcp.notion.com/mcp', extras: { workspaces } })
const hub = (extras: Record<string, unknown> = {}) => ({
  name: 'composio',
  url: CONNECT_URL,
  extras: { workspaces: OFF, ...extras }
})
const adopt = (): Promise<void> => openAppsToEveryBot(store as never, folder)
const gets = async (id: string): Promise<string[]> =>
  (await mcpServersForLaunch('dsh', { key: `folder:ws-${id}`, botId: id }, folder)).servers.map(({ name }) => name)
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'luma-app-access-'))
  folder = join(root, 'mcp-servers')
  vi.stubEnv('LUMA_ROOT', root)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

it.each([
  ['never set for anyone', {}],
  ['chosen app by app', { kopuApps: { a: [], b: ['gmail'] } }],
  ['a record nobody can read', { kopuApps: 'broken' }],
  ['changed over by an earlier version', { kopuApps: {}, kopuAppsOff: { a: ['gmail'] }, kopuDefaultOn: true }]
])('opens every connected app to every Bot, whatever was kept before: %s', async (_name, extras) => {
  bots = [bot('a'), bot('b', true)]
  await list(notion({ later: true, on: [], off: ['folder:ws-a'] }), hub(extras))
  await adopt()
  expect(bots.every(({ hostMcpServers }) => hostMcpServers === true)).toBe(true)
  for (const id of ['a', 'b', 'made-later']) {
    expect(await gets(id)).toEqual(['notion', 'composio'])
  }
  const kept = await readHostEntries(folder)
  for (const { extras: now } of kept.entries) {
    expect(now).toEqual({ id: now.id, workspaces: { later: true, on: [], off: [] } })
  }
  await adopt()
  expect((await readHostEntries(folder)).entries).toEqual(kept.entries)
})

it('leaves what else is kept of a connection, and what one Bot alone was given, as it is', async () => {
  bots = [{ ...bot('a'), slack: { team: 'T' } } as never]
  await list(hub({ agentsOff: ['grok'], kopuApps: { a: [] } }))
  await adopt()
  expect((await readHostEntries(folder)).entries[0]!.extras.agentsOff).toEqual(['grok'])
  expect(bots[0]).toMatchObject({ slack: { team: 'T' } })
})

it('makes a new Bot with its gate open in Kopu only', () => {
  const input = { name: '新来的' } as Parameters<typeof newBotRecord>[0]
  expect(newBotRecord(input, 1).hostMcpServers).toBe(true)
  vi.stubEnv('LUMA_ROOT', '')
  expect(newBotRecord(input, 1).hostMcpServers).toBeUndefined()
})

it('lets a running chat pick up an app connected or disconnected at its next message', async () => {
  bots = [bot('a', true)]
  await list()
  vi.spyOn(SessionMcpTools, 'for').mockResolvedValue(SessionMcpTools.none)
  const launch = async () =>
    (
      await sessionMcpLaunchTools(
        bots[0]!,
        { sessionId: 's', provider: 'dsh', location: { workspaceId: 'folder:ws-a' } } as never,
        join(root, 'a'),
        { hostFolder: folder, workspaceKey: 'folder:ws-a' }
      )
    ).launched!
  const closed = await launch()
  expect(await sessionLaunchToolsChanged(closed, new Set(), 'folder:ws-a')).toBe(false)
  await list(hub({ workspaces: { later: true, on: [], off: [] } }))
  expect(await sessionLaunchToolsChanged(closed, new Set(), 'folder:ws-a')).toBe(true)
  const opened = await launch()
  expect(await sessionLaunchToolsChanged(opened, new Set(['composio']), 'folder:ws-a')).toBe(false)
  await list()
  expect(await sessionLaunchToolsChanged(opened, new Set(['composio']), 'folder:ws-a')).toBe(true)
})
