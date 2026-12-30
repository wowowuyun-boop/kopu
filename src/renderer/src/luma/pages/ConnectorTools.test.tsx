// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { McpServerView } from '@/runtime/mcp-servers/mcp-servers-client'

const mocks = vi.hoisted(() => ({
  readMcpServerList: vi.fn(),
  addMcpServer: vi.fn(),
  removeMcpServer: vi.fn(),
  startMcpServerSignIn: vi.fn(),
  waitMcpServerSignIn: vi.fn(),
  cancelMcpServerSignIn: vi.fn(),
  openUrl: vi.fn(),
  copy: vi.fn(),
  github: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn()
}))

vi.mock('sonner', () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError }
}))
vi.mock('@/lib/mcp-servers-changed-window-event', () => ({
  onMcpServersChanged: () => () => {}
}))
vi.mock('@/runtime/mcp-servers/mcp-servers-client', () => ({
  readMcpServerList: mocks.readMcpServerList,
  addMcpServer: mocks.addMcpServer,
  removeMcpServer: mocks.removeMcpServer,
  startMcpServerSignIn: mocks.startMcpServerSignIn,
  waitMcpServerSignIn: mocks.waitMcpServerSignIn,
  cancelMcpServerSignIn: mocks.cancelMcpServerSignIn
}))
vi.mock('../state/view', () => ({
  showLumaPage: vi.fn()
}))

import type { AppRequest, AppReply } from '../../../../shared/luma/composio'
import type { GitHubStatus } from '../../../../shared/luma/github'
import { DeviceCodeModal } from './DeviceCodeModal'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { CONNECT_APPS } from '../../../../shared/luma/connect-card'
import { listConnections } from './connection-entries'
import { ConnectorDetail } from './ConnectorDetail'
import { ConnectorTools } from './ConnectorTools'
import { connectorErrorWords } from './connector-tools'
import { useConnections } from './use-connections'

const HUB = 'https://connect.composio.dev/mcp'

function makeServer(overrides: Partial<McpServerView> = {}): McpServerView {
  return {
    id: 'srv-notion',
    name: 'notion',
    detail: 'https://mcp.notion.com/mcp',
    transport: 'http',
    remote: false,
    signIn: { state: 'signed-in', limited: false },
    agentsOff: [],
    workspaces: { later: true, on: [], off: [] },
    sharedProcess: false,
    ...overrides
  }
}

/** A host that keeps what it is told, as the real one does. */
const host = {
  servers: [] as McpServerView[],
  states: {} as NonNullable<AppReply['states']>,
  /** What GitHub's own sign-in says next, one answer a question. */
  github: [] as GitHubStatus[]
}

function startHost(): void {
  host.servers = []
  host.states = {}
  host.github = []
  mocks.readMcpServerList.mockImplementation(async () => ({ servers: [...host.servers] }))
  mocks.addMcpServer.mockImplementation(async (_target, { source, name, workspaces }) => {
    const added = makeServer({
      id: `srv-${name ?? 'custom'}`,
      name: name ?? new URL(source).host,
      detail: source,
      workspaces,
      signIn: { state: 'signed-out' }
    })
    host.servers.push(added)
    return added
  })
  mocks.removeMcpServer.mockImplementation(async (_target, id) => {
    host.servers = host.servers.filter((server) => server.id !== id)
  })
  mocks.startMcpServerSignIn.mockImplementation(async (_target, id) => ({
    flowId: id,
    revision: 1,
    expiresAt: Date.now() + 60_000,
    state: 'waiting',
    authorizationUrl: `${new URL(host.servers.find((server) => server.id === id)!.detail).origin}/authorize`,
    redirectUri: 'http://127.0.0.1:1/callback'
  }))
  mocks.waitMcpServerSignIn.mockImplementation(async (_target, flowId) => {
    host.servers = host.servers.map((server) =>
      server.id === flowId ? { ...server, signIn: { state: 'signed-in', limited: false } } : server
    )
    return { flowId, revision: 2, expiresAt: Date.now() + 60_000, state: 'done' }
  })
  mocks.copy.mockResolvedValue(undefined)
  mocks.github.mockImplementation(async ({ kind }: { kind: string }): Promise<GitHubStatus> => {
    if (kind === 'disconnect') {
      host.servers = host.servers.filter(({ id }) => id !== 'srv-github')
      return { state: 'disconnected' }
    }
    return (host.github.length > 1 ? host.github.shift() : host.github[0]) ?? { state: 'disconnected' }
  })
  ;(window as unknown as { api?: unknown }).api = {
    shell: { openUrl: mocks.openUrl },
    ui: { writeClipboardText: mocks.copy },
    lumaGitHub: mocks.github,
    lumaApps: vi.fn(async (request: AppRequest): Promise<AppReply> => {
      if (request.kind === 'status') return { states: host.states }
      host.states = { ...host.states, [request.app!]: true }
      return { active: true }
    })
  }
}

function Page({ words = '', detail }: { words?: string; detail?: string }): React.JSX.Element {
  const connections = useConnections()
  const entry = connections.list.find(({ key }) => key === detail)
  return (
    <>
      {connections.code ? (
        <DeviceCodeModal code={connections.code} onOpen={connections.reopen} onClose={connections.cancel} />
      ) : null}
      {entry ? (
        <ConnectorDetail entry={entry} connections={connections} />
      ) : (
        <ConnectorTools connections={connections} words={words} />
      )}
    </>
  )
}

const show = (props: Parameters<typeof Page>[0] = {}) =>
  render(
    <ConfirmationDialogProvider>
      <Page {...props} />
    </ConfirmationDialogProvider>
  )

/** The row or card of one app. */
const itemOf = (name: string): HTMLElement =>
  screen.getByRole('button', { name: `${name}，查看详情` }).parentElement!
const press = async (inside: HTMLElement, name: string): Promise<void> => {
  await act(async () => {
    fireEvent.click(within(inside).getByRole('button', { name }))
  })
}

describe('「连接」页的应用', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    localStorage.clear()
    startHost()
  })
  afterEach(cleanup)

  it('lists the makers’ own services apart from those through Composio, in plain words', async () => {
    const { container } = show()
    await waitFor(() => itemOf('Notion'))
    for (const name of ['飞书', '腾讯文档', '滴答清单', 'Canva', 'Gmail', 'GitHub', 'Google 云端硬盘']) {
      expect(within(itemOf(name)).getByRole('button', { name: '连接' })).toBeTruthy()
    }
    const hub = screen.getByText('以下应用通过第三方服务 Composio 连接，登录信息由 Composio 保管。').parentElement!
    expect(hub.contains(itemOf('Slack'))).toBe(true)
    expect(hub.contains(itemOf('GitHub'))).toBe(false)
    expect(hub.contains(itemOf('Canva'))).toBe(false)
    expect(container.textContent).not.toMatch(/\bMCP\b|\bOAuth\b|\bAPI\b/i)
  })

  it.each([
    ['腾讯文档', 'txdocs', 'https://docs.qq.com/openapi/mcp'],
    ['滴答清单', 'dida', 'https://mcp.dida365.com'],
    ['Canva', 'canva', 'https://mcp.canva.com/mcp']
  ])('connects %s through its own address and opens it to every Bot', async (name, id, source) => {
    show()
    await waitFor(() => itemOf(name))
    await press(itemOf(name), '连接')
    expect(mocks.addMcpServer).toHaveBeenCalledWith(expect.anything(), {
      source,
      name: id,
      workspaces: { later: true, on: [], off: [] }
    })
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        expect.stringMatching(`^已连接 ?${name}$`),
        expect.objectContaining({ description: '所有 Bot 现在都可以使用。' })
      )
    )
    expect(mocks.openUrl).toHaveBeenCalledWith(`${new URL(source).origin}/authorize`)
  })

  it('connects Gmail through Composio and says every Bot can use it', async () => {
    show()
    await waitFor(() => itemOf('Gmail'))
    await press(itemOf('Gmail'), '连接')
    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(
        '已连接 Gmail',
        expect.objectContaining({ description: '所有 Bot 现在都可以使用。' })
      )
    )
    expect(within(itemOf('Gmail')).getByText('已连接')).toBeTruthy()
    expect(within(itemOf('Slack')).getByRole('button', { name: '连接' })).toBeTruthy()
  })

  const GITHUB_WAITING: GitHubStatus = {
    state: 'waiting',
    userCode: 'WDJB-MJHT',
    verificationUri: 'https://github.com/login/device'
  }
  const GITHUB_SERVER = { id: 'srv-github', name: 'github', detail: 'https://api.githubcopilot.com/mcp/' }

  it('shows the GitHub code first, then one button copies it and opens the page', async () => {
    host.github = [GITHUB_WAITING, GITHUB_WAITING]
    show()
    await waitFor(() => itemOf('GitHub'))
    await press(itemOf('GitHub'), '连接')
    expect(mocks.github).toHaveBeenCalledWith({ kind: 'start', openBrowser: false })
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('WDJB-MJHT')).toBeTruthy()
    expect(mocks.openUrl).not.toHaveBeenCalled()
    await press(dialog, '复制并打开 GitHub')
    expect(mocks.copy).toHaveBeenCalledWith('WDJB-MJHT')
    expect(mocks.openUrl).toHaveBeenCalledWith('https://github.com/login/device')
    host.servers = [makeServer(GITHUB_SERVER)]
    host.github = [{ state: 'connected', serverId: 'srv-github', account: 'octocat' }]
    await waitFor(() => expect(within(itemOf('GitHub')).getByText('octocat')).toBeTruthy(), { timeout: 4_000 })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      '已连接 GitHub',
      expect.objectContaining({ description: '所有 Bot 现在都可以使用。' })
    )
  })

  it('cancels GitHub by closing the code, and disconnects it on its own way', async () => {
    host.github = [GITHUB_WAITING]
    const { unmount } = show()
    await waitFor(() => itemOf('GitHub'))
    await press(itemOf('GitHub'), '连接')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(mocks.github).toHaveBeenLastCalledWith({ kind: 'cancel' })
    expect(within(itemOf('GitHub')).getByRole('button', { name: '连接' })).toBeTruthy()
    unmount()
    host.servers = [makeServer(GITHUB_SERVER)]
    show()
    await waitFor(() => within(itemOf('GitHub')).getByRole('button', { name: '断开' }))
    await press(itemOf('GitHub'), '断开')
    await press((await screen.findByText('断开 GitHub？', {}, { timeout: 10_000 })).closest<HTMLElement>('[role$="dialog"]')!, '断开')
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith('已断开 GitHub'))
    expect(mocks.github).toHaveBeenCalledWith({ kind: 'disconnect' })
    expect(mocks.removeMcpServer).not.toHaveBeenCalled()
  })

  it('keeps a GitHub connected through Composio before, beside the direct one', async () => {
    host.servers = [makeServer({ id: 'srv-hub', name: 'composio', detail: HUB })]
    host.states = { github: true }
    show()
    await waitFor(() => itemOf('GitHub（Composio）'))
    expect(within(itemOf('GitHub')).getByRole('button', { name: '连接' })).toBeTruthy()
  })

  it('waits for the browser, and cancelling ends that sign-in', async () => {
    mocks.waitMcpServerSignIn.mockReturnValue(new Promise(() => {}))
    show()
    await waitFor(() => itemOf('Canva'))
    await press(itemOf('Canva'), '连接')
    expect(within(itemOf('Canva')).getByText('请在浏览器中完成授权')).toBeTruthy()
    await press(itemOf('Canva'), '取消')
    expect(mocks.cancelMcpServerSignIn).toHaveBeenCalledWith(expect.anything(), 'srv-canva')
    expect(within(itemOf('Canva')).getByRole('button', { name: '连接' })).toBeTruthy()
  })

  it('says why a sign-in failed and lets it be tried again', async () => {
    mocks.waitMcpServerSignIn.mockResolvedValueOnce({ flowId: 'x', revision: 2, expiresAt: 0, state: 'failed', code: 'denied' })
    show()
    await waitFor(() => itemOf('Canva'))
    await press(itemOf('Canva'), '连接')
    await waitFor(() => expect(within(itemOf('Canva')).getByText('未获得授权，已取消连接。')).toBeTruthy())
    await press(itemOf('Canva'), '重试')
    await waitFor(() => expect(within(itemOf('Canva')).getByText('已连接')).toBeTruthy())
    expect(mocks.addMcpServer).toHaveBeenCalledTimes(1)
  })

  it('puts a lost sign-in first and signs in again without adding it twice', async () => {
    host.servers = [
      makeServer(),
      makeServer({ id: 'srv-feishu', name: 'feishu', detail: 'https://mcp.feishu.cn/mcp', signIn: { state: 'lost' } })
    ]
    show()
    await waitFor(() => itemOf('飞书'))
    expect(itemOf('飞书').compareDocumentPosition(itemOf('Notion')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(itemOf('飞书')).getByText('登录已过期')).toBeTruthy()
    await press(itemOf('飞书'), '重新登录')
    await waitFor(() => expect(within(itemOf('飞书')).getByText('已连接')).toBeTruthy())
    expect(mocks.addMcpServer).not.toHaveBeenCalled()
  })

  it('finds by other names, and offers a custom address when nothing matches', async () => {
    const { rerender } = show({ words: 'ticktick' })
    await waitFor(() => itemOf('滴答清单'))
    expect(screen.queryByText('Notion')).toBeNull()
    rerender(
      <ConfirmationDialogProvider>
        <Page words="不存在的" />
      </ConfirmationDialogProvider>
    )
    expect(screen.getByText('未找到“不存在的”')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '添加自定义地址' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('refuses a bad custom address, then connects a good one', async () => {
    show()
    await waitFor(() => itemOf('Notion'))
    fireEvent.click(screen.getByRole('button', { name: '添加自定义地址' }))
    const box = screen.getByLabelText('服务地址')
    fireEvent.change(box, { target: { value: 'abc' } })
    await press(screen.getByRole('dialog'), '连接')
    expect(screen.getByRole('alert').textContent).toContain('地址格式不正确')
    fireEvent.change(box, { target: { value: 'https://docs.example.com/service' } })
    await press(screen.getByRole('dialog'), '连接')
    await waitFor(() => expect(within(itemOf('docs.example.com')).getByText('已连接')).toBeTruthy())
  })
})

describe('一个应用的详情', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    localStorage.clear()
    startHost()
  })
  afterEach(cleanup)

  it('says how it is connected and what is asked first, with no switch for any Bot', async () => {
    host.servers = [
      makeServer({ workspaces: { later: true, on: [], off: ['folder:ws-a'] } }),
      makeServer({ id: 'srv-hub', name: 'composio', detail: HUB })
    ]
    host.states = { gmail: true }
    const { container, unmount } = show({ detail: 'gmail' })
    const button = await screen.findByRole('button', { name: '前往 Composio 断开' })
    expect([...container.querySelectorAll('h3')].map((title) => title.textContent)).toEqual(['连接信息', '操作权限'])
    expect(screen.queryByRole('switch')).toBeNull()
    // One app alone can only be disconnected at Composio, and the button says so.
    fireEvent.click(button)
    expect(mocks.openUrl).toHaveBeenCalledWith('https://dashboard.composio.dev')
    unmount()
    show({ detail: 'notion' })
    expect(await screen.findByRole('button', { name: '断开' })).toBeTruthy()
    expect(screen.queryByRole('switch')).toBeNull()
  })
})

it('names the same apps, at the same addresses, on the page and on a card in the chat', () => {
  const page = listConnections({ servers: [], apps: {}, active: null, errors: {} })
  expect(CONNECT_APPS.map((app) => [app.key, app.name, 'url' in app ? app.url : undefined])).toEqual(
    page.map(({ key, name, preset }) => [key, name, preset?.url]).toSorted((a, b) => order(a[0]) - order(b[0]))
  )
})
const order = (key: string | undefined): number => CONNECT_APPS.findIndex((app) => app.key === key)

it('formats quota, rate limit, expired login, and unreachable errors in formal Chinese without jargon', () => {
  const cases = [
    [new Error('402 Plan limit quota exceeded'), '额度已用完'],
    [new Error('429 Too many requests rate limit'), '过于频繁'],
    [new Error('401 Unauthorized token expired'), '登录已过期或失效'],
    [new Error('ECONNREFUSED network unreachable'), '无法连接到该服务']
  ] as const
  for (const [err, expected] of cases) {
    const words = connectorErrorWords(err)
    expect(words).toContain(expected)
    expect(words).not.toMatch(/\bMCP\b|\bOAuth\b|\bAPI\b/i)
  }
})
