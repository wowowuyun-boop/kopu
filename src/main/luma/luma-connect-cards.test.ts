// 连接卡：能用就不出，不能用才出；答过的、被新卡代替的不再生效；重开也记得。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import { CONNECT_URL } from '../../shared/luma/composio'
import { CONNECT_APPS, connectAppOf } from '../../shared/luma/connect-card'

const folder = mkdtempSync(join(tmpdir(), 'luma-connect-cards-'))
process.env.ORCA_USER_DATA_PATH = folder
const seen = vi.hoisted(() => ({
  lines: [] as { session: string; text: string; id: string }[],
  shows: true,
  said: [] as string[][],
  servers: [] as Record<string, unknown>[],
  states: (): Promise<{ states?: Record<string, boolean> }> => Promise.resolve({ states: {} })
}))
vi.mock('../orca-profiles/profile-storage-paths', () => ({ getProfileUserDataPath: () => folder }))
vi.mock('../bots/bot-session-tabs', () => ({
  botOfSession: (bots: { list: () => Bot[] }, session: string) => bots.list().find(({ id }) => session.startsWith(`${id}-`)) ?? null
}))
vi.mock('../bots/bot-chat-session', () => ({
  runtimeBotChats: () => ({ sendToSession: (...said: string[]) => Promise.resolve(void seen.said.push(said)) })
}))
vi.mock('../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({ getStructuredAgentSessionHost: () => ({}) }))
vi.mock('../bots/bot-chat-status-line', () => ({
  writeInChatThrough: (_host: unknown, session: string, { text }: { text: string }, id: string) => {
    if (seen.shows) seen.lines.push({ session, text, id })
    return Promise.resolve(seen.shows)
  }
}))
vi.mock('./luma-remember', () => ({ NOTE_LINE: 'luma-note' }))
vi.mock('../bots/tool-relay/composio-connect', () => ({ appConnection: () => seen.states() }))
vi.mock('../mcp-servers/mcp-host-list-folder', () => ({ mcpHostListFolder: () => folder }))
vi.mock('../mcp-servers/mcp-host-list', () => ({
  readMcpHostList: () => Promise.resolve({ servers: seen.servers }),
  readHostEntries: () =>
    Promise.resolve({ entries: seen.servers.map(({ id, detail }) => ({ id, server: { url: detail, credential: 'c' } })) })
}))
const { answerConnectCard, offerConnect, readConnectCard } = await import('./luma-connect-cards')

const bot = (id: string): Bot => ({ id, name: id, hostMcpServers: true }) as Bot
const runtime = { bots: { list: () => [bot('a'), bot('b')] } } as never
const offer = (app: string, session = 'a-1') => offerConnect(runtime, { sessionId: session, app })
const server = (detail: string, more = {}) => ({
  id: `s-${detail}`,
  detail,
  signIn: { state: 'signed-in' },
  ...more
})
const lastCard = () => readConnectCard(/connect-([0-9a-f]{10}):$/.exec(seen.lines.at(-1)!.id)![1]!)

beforeEach(() => {
  Object.assign(seen, { lines: [], said: [], shows: true, servers: [], states: () => Promise.resolve({ states: {} }) })
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

it('knows every app by the names people use', () => {
  expect(['gmail', '谷歌日历', 'Google云盘', '「飞书」', '可画', 'GITHUB', 'TickTick'].map((said) => connectAppOf(said)?.key)).toEqual([
    'gmail', 'googlecalendar', 'googledrive', 'feishu', 'canva', 'github', 'dida'
  ])
  expect(new Set(CONNECT_APPS.map(({ key }) => key)).size).toBe(CONNECT_APPS.length)
})

it('shows a card for an app not signed in to, or signed in to but lost', async () => {
  expect(await offer('Notion')).toEqual({ name: 'Notion', result: 'shown' })
  expect(seen.lines).toEqual([{ session: 'a-1', text: '是否连接「Notion」？', id: expect.stringMatching(/^luma-note:connect-[0-9a-f]{10}:$/) }])
  expect(await lastCard()).toMatchObject({ app: 'notion', name: 'Notion', botId: 'a', status: 'open' })
  seen.servers = [server('https://mcp.notion.com/mcp', { signIn: { state: 'lost' } })]
  expect((await offer('Notion')).result).toBe('shown')
})

it('shows none for an app that is connected, whichever Bot asks', async () => {
  seen.servers = [server('https://mcp.notion.com/mcp')]
  expect((await offer('Notion', 'a-1')).result).toBe('usable')
  expect((await offer('Notion', 'b-1')).result).toBe('usable')
  expect(seen.lines).toHaveLength(0)
})

it('goes by the one app behind Composio, not by Composio', async () => {
  seen.servers = [server(CONNECT_URL)]
  seen.states = () => Promise.resolve({ states: { gmail: true, slack: false } })
  expect((await offer('Gmail')).result).toBe('usable')
  expect((await offer('Slack')).result).toBe('shown')
  seen.states = () => Promise.reject(new Error('offline'))
  expect((await offer('Gmail', 'b-1')).result).toBe('shown')
})

it('never says a card is there when it could not be written, and leaves the older one open', async () => {
  await offer('Canva')
  const older = await lastCard()
  seen.shows = false
  expect((await offer('Canva')).result).toBe('not-shown')
  expect((await readConnectCard(older.id)).status).toBe('open')
})

it('keeps the first answer, and only the newest card of an app asks', async () => {
  await offer('GitHub')
  const first = await lastCard()
  await offer('GitHub', 'b-1')
  const other = await lastCard()
  await offer('GitHub', 'a-2')
  const newest = await lastCard()
  expect((await readConnectCard(first.id)).status).toBe('replaced')
  expect((await readConnectCard(other.id)).status).toBe('open')
  expect((await answerConnectCard(runtime, first.id, 'done')).status).toBe('replaced')
  expect((await answerConnectCard(runtime, newest.id, 'declined')).status).toBe('declined')
  expect((await answerConnectCard(runtime, newest.id, 'done')).status).toBe('declined')
  // Read from the file, as after a restart.
  vi.resetModules()
  const again = await import('./luma-connect-cards')
  expect((await again.readConnectCard(newest.id)).status).toBe('declined')
})

it('has the Bot go on in the card’s own chat, once, when the owner’s press there connected it', async () => {
  await offer('Gmail', 'a-side')
  const { id } = await lastCard()
  await Promise.all([answerConnectCard(runtime, id, 'done', true), answerConnectCard(runtime, id, 'done', true)])
  await answerConnectCard(runtime, id, 'done', true)
  expect(seen.said).toEqual([['a', 'a-side', '已连接 Gmail，请继续。']])
  await offer('飞书', 'b-1')
  await answerConnectCard(runtime, (await lastCard()).id, 'done', true)
  expect(seen.said.at(-1)).toEqual(['b', 'b-1', '已连接飞书，请继续。'])
})

it('says nothing to the Bot when declined, replaced, connected elsewhere, or only read again', async () => {
  await offer('Slack')
  const older = (await lastCard()).id
  await offer('Slack')
  const newer = (await lastCard()).id
  await answerConnectCard(runtime, older, 'done', true)
  await readConnectCard(newer)
  await answerConnectCard(runtime, newer, 'declined', true)
  await answerConnectCard(runtime, newer, 'done', true)
  await offer('Outlook')
  await answerConnectCard(runtime, (await lastCard()).id, 'done')
  expect(seen.said).toEqual([])
})

it('refuses an app it does not know, and a chat that is no Bot’s', async () => {
  await expect(offer('支付宝')).rejects.toThrow('没有叫「支付宝」的应用')
  await expect(offer('Gmail', 'nobody')).rejects.toThrow('只有 Bot 自己的聊天里')
})
