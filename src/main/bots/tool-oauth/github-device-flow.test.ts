// End-to-end tests for Kopu's direct GitHub Device Flow against a local fake GitHub server:
// waiting, slow_down, access_denied, expired_token, local expiry, cancel, offline, token refresh
// (rotation + HTTP-200 GitHub refresh errors + non-refreshable expiry), BotToolRelay narrowing
// headers, disconnect, strict github.com URL validation, and zero secret leakage.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GITHUB_CLIENT_ID,
  GITHUB_MCP_EXCLUDE_TOOLS,
  GITHUB_MCP_TOOLSETS,
  GITHUB_MINIMAL_SCOPE,
  GITHUB_VERIFICATION_URI,
  isAllowedGitHubUrl,
  isGitHubMcpUrl
} from '../../../shared/luma/github'
import {
  _resetSecretStoreForTests,
  setSecretStore
} from '../../../shared/secure-storage/secret-store'
import {
  botToolCredentialsFingerprint,
  botToolCredentialsPath,
  readBotToolOAuth,
  useBotToolCredentialsRoot
} from '../bot-tool-credentials'
import { BotToolRelay, relayToolUrl } from '../tool-relay/bot-tool-relay'
import { readMcpHostList, setMcpServerWorkspaces } from '../../mcp-servers/mcp-host-list'
import { setBotToolOAuthDeps } from './bot-tool-oauth'
import {
  botToolAccessToken,
  botToolSignInState,
  refreshBotToolAccessToken
} from './bot-tool-oauth-tokens'
import {
  cancelGitHubDeviceFlow,
  disconnectGitHub,
  githubDeviceFlowStatus,
  resetGitHubDeviceFlowStateForTests,
  setGitHubDeviceFlowDeps,
  settleGitHubDeviceFlowForTests,
  startGitHubDeviceFlow
} from './github-device-flow'

type PollStep =
  | { status?: number; body: Record<string, unknown> }
  | { drop: true }

class FakeGitHubServer {
  server: Server
  base = ''
  deviceCodeResponse: { status?: number; body: Record<string, unknown> } = {
    body: {
      device_code: 'secret-device-code-001',
      user_code: 'ABCD-1234',
      verification_uri: GITHUB_VERIFICATION_URI,
      expires_in: 900,
      interval: 5
    }
  }
  pollSteps: PollStep[] = []
  refreshHandler:
    | ((params: URLSearchParams) => { status?: number; body: Record<string, unknown> })
    | null = null
  userLogin: string | null = 'octocat'
  mcpStatus = 200
  mcpExpectedToken = 'ghu_access_token_001'
  deviceHits: URLSearchParams[] = []
  tokenHits: URLSearchParams[] = []
  refreshHits: URLSearchParams[] = []
  mcpHits: Array<{ auth?: string; toolsets?: string; excludeTools?: string }> = []
  onPollHit: ((hitIndex: number) => void) | null = null

  constructor() {
    this.server = createServer((req, res) => this.handle(req, res))
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve))
    const addr = this.server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    this.base = `http://127.0.0.1:${port}`
  }

  close(): void {
    this.server.closeAllConnections()
    this.server.close()
  }

  get endpoints() {
    return {
      mcpUrl: `${this.base}/mcp`,
      issuer: `${this.base}/login/oauth`,
      deviceCodeUrl: `${this.base}/login/device/code`,
      tokenUrl: `${this.base}/login/oauth/access_token`,
      userApiUrl: `${this.base}/user`,
      clientId: GITHUB_CLIENT_ID,
      scope: GITHUB_MINIMAL_SCOPE
    }
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url ?? '/', this.base)
    if (url.pathname === '/.well-known/oauth-authorization-server/login/oauth') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          issuer: `${this.base}/login/oauth`,
          authorization_endpoint: `${this.base}/login/oauth/authorize`,
          token_endpoint: `${this.base}/login/oauth/access_token`,
          device_authorization_endpoint: `${this.base}/login/device/code`,
          response_types_supported: ['code'],
          grant_types_supported: [
            'authorization_code',
            'refresh_token',
            'urn:ietf:params:oauth:grant-type:device_code'
          ]
        })
      )
      return
    }
    if (url.pathname === '/user' && req.method === 'GET') {
      if (!this.userLogin) {
        res.writeHead(500).end()
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ login: this.userLogin }))
      return
    }

    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      if (url.pathname === '/login/device/code' && req.method === 'POST') {
        this.deviceHits.push(new URLSearchParams(body))
        res.writeHead(this.deviceCodeResponse.status ?? 200, {
          'content-type': 'application/json'
        })
        res.end(JSON.stringify(this.deviceCodeResponse.body))
        return
      }
      if (url.pathname === '/login/oauth/access_token' && req.method === 'POST') {
        const params = new URLSearchParams(body)
        if (params.get('grant_type') === 'refresh_token') {
          this.refreshHits.push(params)
          const reply = this.refreshHandler
            ? this.refreshHandler(params)
            : {
                status: 200,
                body: {
                  access_token: 'ghu_access_token_002',
                  token_type: 'bearer',
                  expires_in: 28800,
                  refresh_token: 'ghr_refresh_token_002',
                  refresh_token_expires_in: 15897600,
                  scope: GITHUB_MINIMAL_SCOPE
                }
              }
          res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' })
          res.end(JSON.stringify(reply.body))
          return
        }
        this.tokenHits.push(params)
        const hitIndex = this.tokenHits.length
        this.onPollHit?.(hitIndex)
        const step = this.pollSteps.shift() ?? { body: { error: 'authorization_pending' } }
        if ('drop' in step) {
          req.socket.destroy()
          return
        }
        res.writeHead(step.status ?? 200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(step.body))
        return
      }
      if (url.pathname === '/mcp' && req.method === 'POST') {
        const auth = req.headers.authorization
        const toolsets = req.headers['x-mcp-toolsets']
        const excludeTools = req.headers['x-mcp-exclude-tools']
        this.mcpHits.push({
          auth: typeof auth === 'string' ? auth : undefined,
          toolsets: typeof toolsets === 'string' ? toolsets : undefined,
          excludeTools: typeof excludeTools === 'string' ? excludeTools : undefined
        })
        if (auth !== `Bearer ${this.mcpExpectedToken}`) {
          res.writeHead(401, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: 'unauthorized' }))
          return
        }
        res.writeHead(this.mcpStatus, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: { tools: [{ name: 'get_file_contents' }, { name: 'list_issues' }] }
          })
        )
        return
      }
      res.writeHead(404).end()
    })
  }
}

const dirs: string[] = []
const tempDir = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

let fake: FakeGitHubServer
let folder: string
let clock = 1_000_000
let openedUrls: string[] = []
let sleepDurations: number[] = []

beforeEach(async () => {
  useBotToolCredentialsRoot(tempDir('gh-device-store-'))
  setSecretStore({
    isEncryptionAvailable: () => true,
    encryptString: (text) => Buffer.from(`sealed(${text})`, 'utf8'),
    decryptString: (cipher) => cipher.toString('utf8').replace(/^sealed\((.*)\)$/s, '$1'),
    describeProtectionGap: () => null
  })
  folder = tempDir('gh-host-list-')
  clock = 1_000_000
  openedUrls = []
  sleepDurations = []
  fake = new FakeGitHubServer()
  await fake.start()

  const localFetch = (url: string | URL, init?: RequestInit) => globalThis.fetch(url, init)
  setBotToolOAuthDeps({ fetch: localFetch, now: () => clock })
  setGitHubDeviceFlowDeps({
    fetch: localFetch,
    now: () => clock,
    sleep: async (ms, signal) => {
      sleepDurations.push(ms)
      if (signal.aborted) return
      clock += ms
      await Promise.resolve()
    },
    openBrowser: async (url) => {
      openedUrls.push(url)
    },
    endpoints: fake.endpoints,
    minIntervalMs: 0
  })
})

afterEach(() => {
  resetGitHubDeviceFlowStateForTests()
  setGitHubDeviceFlowDeps({})
  setBotToolOAuthDeps({})
  fake?.close()
  useBotToolCredentialsRoot(null)
  _resetSecretStoreForTests()
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('GitHub URL allowlists', () => {
  it('allows only https://github.com/login/device and https://api.githubcopilot.com/mcp/', () => {
    expect(isAllowedGitHubUrl('https://github.com/login/device')).toBe(true)
    expect(isAllowedGitHubUrl('https://github.com/login/device/')).toBe(true)
    expect(isAllowedGitHubUrl('http://github.com/login/device')).toBe(false)
    expect(isAllowedGitHubUrl('https://github.com.evil.com/login/device')).toBe(false)
    expect(isAllowedGitHubUrl('https://evil.com/login/device')).toBe(false)
    expect(isAllowedGitHubUrl('https://user@github.com/login/device')).toBe(false)
    expect(isAllowedGitHubUrl('https://github.com:8443/login/device')).toBe(false)
    expect(isAllowedGitHubUrl('https://github.com/settings/tokens')).toBe(false)

    expect(isGitHubMcpUrl('https://api.githubcopilot.com/mcp/')).toBe(true)
    expect(isGitHubMcpUrl('https://api.githubcopilot.com/mcp')).toBe(true)
    expect(isGitHubMcpUrl('http://api.githubcopilot.com/mcp/')).toBe(false)
    expect(isGitHubMcpUrl('https://api.githubcopilot.com/mcp?x=1')).toBe(false)
  })
})

describe('GitHub Device Flow against local fake GitHub server', () => {
  it('waits on authorization_pending, slows down on slow_down, saves sealed tokens + account, and hides secrets', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    fake.pollSteps = [
      { body: { error: 'authorization_pending' } },
      { body: { error: 'slow_down', interval: 10 } },
      { body: { error: 'slow_down' } }, // no interval field -> adds +5s to 10s = 15s
      {
        body: {
          access_token: 'ghu_access_token_001',
          token_type: 'bearer',
          expires_in: 28800,
          refresh_token: 'ghr_refresh_token_001',
          refresh_token_expires_in: 15897600,
          scope: GITHUB_MINIMAL_SCOPE
        }
      }
    ]

    const started = await startGitHubDeviceFlow({ folder })
    expect(started).toMatchObject({
      state: 'waiting',
      userCode: 'ABCD-1234',
      verificationUri: GITHUB_VERIFICATION_URI,
      interval: 5
    })
    // Secret device_code is never exposed in status.
    expect(JSON.stringify(started)).not.toContain('secret-device-code-001')
    expect(openedUrls).toEqual([GITHUB_VERIFICATION_URI])
    expect(fake.deviceHits[0]?.get('client_id')).toBe(GITHUB_CLIENT_ID)
    expect(fake.deviceHits[0]?.get('scope')).toBe(GITHUB_MINIMAL_SCOPE)

    await settleGitHubDeviceFlowForTests(folder)

    // Intervals followed: 5s -> 5s -> 10s (slow_down explicit) -> 15s (slow_down +5s).
    expect(sleepDurations).toEqual([5_000, 5_000, 10_000, 15_000])
    expect(fake.tokenHits).toHaveLength(4)
    expect(fake.tokenHits[0]?.get('client_id')).toBe(GITHUB_CLIENT_ID)
    expect(fake.tokenHits[0]?.get('client_secret')).toBeNull()
    expect(fake.tokenHits[0]?.get('grant_type')).toBe(
      'urn:ietf:params:oauth:grant-type:device_code'
    )

    const status = await githubDeviceFlowStatus(folder)
    expect(status.state).toBe('connected')
    expect(status.account).toBe('octocat')
    expect(status.serverId).toBeTruthy()
    expect(status.userCode).toBeUndefined()
    expect(JSON.stringify(status)).not.toContain('ghu_access_token_001')
    expect(JSON.stringify(status)).not.toContain('ghr_refresh_token_001')
    expect(JSON.stringify(status)).not.toContain('secret-device-code-001')

    // Every bot can use it once connected.
    const hostList = await readMcpHostList(folder)
    expect(hostList.servers).toHaveLength(1)
    expect(hostList.servers[0]).toMatchObject({
      id: status.serverId,
      name: 'github',
      workspaces: { later: true, on: [], off: [] },
      signIn: { state: 'signed-in', limited: false }
    })

    // Tokens sealed on disk, never in plaintext.
    const credFile = botToolCredentialsPath(folder)
    const onDisk = readFileSync(credFile, 'utf8')
    expect(onDisk).not.toContain('ghu_access_token_001')
    expect(onDisk).not.toContain('ghr_refresh_token_001')
    expect(onDisk).not.toContain('secret-device-code-001')

    // No logs leaked tokens or device_code.
    const allLogs = [
      ...warnSpy.mock.calls,
      ...logSpy.mock.calls,
      ...errSpy.mock.calls
    ].flat().join(' ')
    expect(allLogs).not.toContain('ghu_access_token_001')
    expect(allLogs).not.toContain('ghr_refresh_token_001')
    expect(allLogs).not.toContain('secret-device-code-001')
    warnSpy.mockRestore()
    logSpy.mockRestore()
    errSpy.mockRestore()
  })

  it('rejects non-github.com verification_uri without opening browser or polling', async () => {
    fake.deviceCodeResponse = {
      body: {
        device_code: 'secret-device-code-evil',
        user_code: 'EVIL-9999',
        verification_uri: 'https://github.com.evil.example/login/device',
        expires_in: 900,
        interval: 5
      }
    }

    const res = await startGitHubDeviceFlow({ folder })
    expect(res.state).toBe('failed')
    expect(res.failure).toBe('refused')
    expect(openedUrls).toEqual([])
    expect(fake.tokenHits).toHaveLength(0)
    expect(JSON.stringify(res)).not.toContain('secret-device-code-evil')
  })

  it('handles access_denied cleanly', async () => {
    fake.pollSteps = [
      { body: { error: 'authorization_pending' } },
      { body: { error: 'access_denied' } }
    ]

    await startGitHubDeviceFlow({ folder })
    await settleGitHubDeviceFlowForTests(folder)

    const status = await githubDeviceFlowStatus(folder)
    expect(status).toMatchObject({ state: 'failed', failure: 'denied' })
    expect(status.error).toContain('未获得')
    expect((await readMcpHostList(folder)).servers).toEqual([])
  })

  it('handles expired_token from server and local expiry timeout', async () => {
    fake.pollSteps = [{ body: { error: 'expired_token' } }]
    await startGitHubDeviceFlow({ folder })
    await settleGitHubDeviceFlowForTests(folder)
    expect(await githubDeviceFlowStatus(folder)).toMatchObject({
      state: 'failed',
      failure: 'expired'
    })

    // Local clock expiry while still pending.
    fake.deviceCodeResponse = {
      body: {
        device_code: 'secret-short-code',
        user_code: 'SHRT-0001',
        verification_uri: GITHUB_VERIFICATION_URI,
        expires_in: 12,
        interval: 5
      }
    }
    fake.pollSteps = [
      { body: { error: 'authorization_pending' } },
      { body: { error: 'authorization_pending' } }
    ]
    await startGitHubDeviceFlow({ folder })
    await settleGitHubDeviceFlowForTests(folder)
    expect(await githubDeviceFlowStatus(folder)).toMatchObject({
      state: 'failed',
      failure: 'expired'
    })
  })

  it('cancels active polling and never commits a late token', async () => {
    let releaseSleep!: () => void
    setGitHubDeviceFlowDeps({
      fetch: (url, init) => globalThis.fetch(url, init),
      now: () => clock,
      sleep: (_ms, signal) =>
        new Promise<void>((resolve) => {
          releaseSleep = resolve
          signal.addEventListener('abort', () => resolve(), { once: true })
        }),
      openBrowser: async (url) => {
        openedUrls.push(url)
      },
      endpoints: fake.endpoints,
      minIntervalMs: 0
    })

    fake.pollSteps = [
      {
        body: {
          access_token: 'ghu_late_should_not_save',
          token_type: 'bearer',
          expires_in: 28800
        }
      }
    ]

    const started = await startGitHubDeviceFlow({ folder })
    expect(started.state).toBe('waiting')

    const cancelled = await cancelGitHubDeviceFlow(folder)
    releaseSleep()
    await Promise.resolve()

    expect(cancelled.state).toBe('disconnected')
    expect(fake.tokenHits).toHaveLength(0)
    expect((await readMcpHostList(folder)).servers).toEqual([])
  })

  it('handles offline / network drop during start and during polling', async () => {
    // 1. Offline during polling (more drops in a row than are waited out).
    fake.pollSteps = Array.from({ length: 8 }, () => ({ drop: true }))
    await startGitHubDeviceFlow({ folder })
    await settleGitHubDeviceFlowForTests(folder)
    expect(await githubDeviceFlowStatus(folder)).toMatchObject({
      state: 'failed',
      failure: 'unavailable'
    })

    // 2. Offline during initial device-code request.
    fake?.close()
    const offlineStart = await startGitHubDeviceFlow({ folder })
    expect(offlineStart).toMatchObject({
      state: 'failed',
      failure: 'unavailable'
    })
    expect(offlineStart.error).toBeTruthy()
  })

  it('refreshes expiring tokens without client_secret, rotates refresh token, handles GitHub HTTP-200 refresh failures, and preserves per-Bot switches on re-login', async () => {
    fake.pollSteps = [
      {
        body: {
          access_token: 'ghu_access_token_001',
          token_type: 'bearer',
          expires_in: 28800,
          refresh_token: 'ghr_refresh_token_001',
          refresh_token_expires_in: 15897600,
          scope: GITHUB_MINIMAL_SCOPE
        }
      }
    ]
    await startGitHubDeviceFlow({ folder })
    await settleGitHubDeviceFlowForTests(folder)

    const initial = await githubDeviceFlowStatus(folder)
    expect(initial.state).toBe('connected')
    const serverId = initial.serverId!

    // The owner turns it off for one Bot workspace.
    await setMcpServerWorkspaces(
      serverId,
      { later: true, on: [], off: ['bot-ws-1'] },
      { folder }
    )

    const { entries } = await import('../../mcp-servers/mcp-host-list').then((m) =>
      m.readHostEntries(folder)
    )
    const credentialId =
      entries[0] && 'url' in entries[0].server ? entries[0].server.credential! : ''
    const oauthKey = { folder, credentialId }
    const fingerprintBefore = botToolCredentialsFingerprint(folder, new Set([credentialId]))

    // Advance clock near 8h expiry -> botToolAccessToken triggers silent refresh without client_secret.
    clock += 28_800_000 - 30_000
    const refreshed = await botToolAccessToken(oauthKey)
    expect(refreshed).toEqual({ token: 'ghu_access_token_002', grant: 1 })
    expect(fake.refreshHits).toHaveLength(1)
    expect(fake.refreshHits[0]?.get('client_id')).toBe(GITHUB_CLIENT_ID)
    expect(fake.refreshHits[0]?.get('client_secret')).toBeNull()
    expect(fake.refreshHits[0]?.get('grant_type')).toBe('refresh_token')
    expect(fake.refreshHits[0]?.get('refresh_token')).toBe('ghr_refresh_token_001')
    expect(fake.refreshHits[0]?.get('resource')).toBeNull()
    expect(readBotToolOAuth(folder, credentialId)?.record.tokens).toMatchObject({
      access_token: 'ghu_access_token_002',
      refresh_token: 'ghr_refresh_token_002'
    })
    // Account name and fingerprint stay intact across refresh.
    expect((await githubDeviceFlowStatus(folder)).account).toBe('octocat')
    expect(botToolCredentialsFingerprint(folder, new Set([credentialId]))).toBe(fingerprintBefore)

    // Relay forwards Bearer + official narrowing headers, and transparently refreshes on 401.
    const relay = new BotToolRelay((url, init) => globalThis.fetch(url, init))
    try {
      const grant = await relay.grant('bot-1', { host: folder })
      const relayUrl = relayToolUrl(grant.origin, 'host', credentialId, false)

      // Relay forwards Bearer + official narrowing headers, and transparently refreshes on 401.
      fake.mcpExpectedToken = 'ghu_access_token_002'
      const okResp = await fetch(relayUrl, {
        method: 'POST',
        headers: { authorization: `Bearer ${grant.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
      })
      expect(okResp.status).toBe(200)
      expect(fake.mcpHits[0]).toEqual({
        auth: 'Bearer ghu_access_token_002',
        toolsets: GITHUB_MCP_TOOLSETS,
        excludeTools: GITHUB_MCP_EXCLUDE_TOOLS
      })

      // Upstream 401 triggers relay-driven refresh and transparent retry with rotated token.
      fake.mcpExpectedToken = 'ghu_access_token_002b'
      fake.refreshHandler = () => ({
        status: 200,
        body: {
          access_token: 'ghu_access_token_002b',
          token_type: 'bearer',
          expires_in: 28800,
          refresh_token: 'ghr_refresh_token_002b',
          scope: GITHUB_MINIMAL_SCOPE
        }
      })
      const retried = await fetch(relayUrl, {
        method: 'POST',
        headers: { authorization: `Bearer ${grant.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
      })
      expect(retried.status).toBe(200)
      expect(fake.mcpHits.at(-1)?.auth).toBe('Bearer ghu_access_token_002b')
      expect(readBotToolOAuth(folder, credentialId)?.record.tokens?.refresh_token).toBe(
        'ghr_refresh_token_002b'
      )

      // GitHub returns HTTP 200 `{ error: "bad_refresh_token" }` -> marks login as lost / expired.
      fake.refreshHandler = () => ({
        status: 200,
        body: {
          error: 'bad_refresh_token',
          error_description: 'The refresh token passed is incorrect or expired.'
        }
      })
      expect(await refreshBotToolAccessToken(oauthKey, 'ghu_access_token_002b')).toBeNull()
      expect(botToolSignInState(oauthKey)).toEqual({ state: 'lost' })
      expect(await githubDeviceFlowStatus(folder)).toMatchObject({
        state: 'expired',
        serverId,
        account: 'octocat'
      })

      // Re-login updates existing entry in place and preserves serverId + per-Bot workspace switches.
      fake.userLogin = 'octocat-v2'
      fake.pollSteps = [
        {
          body: {
            access_token: 'ghu_access_token_003',
            token_type: 'bearer',
            expires_in: 28800,
            scope: GITHUB_MINIMAL_SCOPE
          }
        }
      ]
      await startGitHubDeviceFlow({ folder })
      await settleGitHubDeviceFlowForTests(folder)

      const relogged = await githubDeviceFlowStatus(folder)
      expect(relogged).toEqual({
        state: 'connected',
        serverId,
        account: 'octocat-v2'
      })
      const afterRelogin = await readMcpHostList(folder)
      expect(afterRelogin.servers).toHaveLength(1)
      expect(afterRelogin.servers[0]?.id).toBe(serverId)
      expect(afterRelogin.servers[0]?.workspaces).toEqual({
        later: true,
        on: [],
        off: ['bot-ws-1']
      })

      // Non-refreshable token (no refresh_token) that expires -> status immediately reports expired.
      clock += 28_800_000 + 1_000
      expect(await githubDeviceFlowStatus(folder)).toMatchObject({
        state: 'expired',
        serverId,
        account: 'octocat-v2'
      })

      // Disconnect removes host entry, deletes sealed credential file, and resets status.
      const disconnected = await disconnectGitHub(folder)
      expect(disconnected).toEqual({ state: 'disconnected' })
      expect(await githubDeviceFlowStatus(folder)).toEqual({ state: 'disconnected' })
      expect((await readMcpHostList(folder)).servers).toEqual([])
      expect(existsSync(botToolCredentialsPath(folder))).toBe(false)
    } finally {
      relay.close()
    }
  })

  it('falls back to re-login if GitHub ever refuses refresh with incorrect_client_credentials', async () => {
    fake.pollSteps = [
      {
        body: {
          access_token: 'ghu_access_token_001',
          token_type: 'bearer',
          expires_in: 28800,
          refresh_token: 'ghr_refresh_token_001',
          scope: GITHUB_MINIMAL_SCOPE
        }
      }
    ]
    await startGitHubDeviceFlow({ folder })
    await settleGitHubDeviceFlowForTests(folder)

    const { entries } = await import('../../mcp-servers/mcp-host-list').then((m) =>
      m.readHostEntries(folder)
    )
    const credentialId =
      entries[0] && 'url' in entries[0].server ? entries[0].server.credential! : ''

    fake.refreshHandler = () => ({
      status: 200,
      body: {
        error: 'incorrect_client_credentials',
        error_description: 'The client_id and/or client_secret passed are incorrect.'
      }
    })

    expect(
      await refreshBotToolAccessToken({ folder, credentialId }, 'ghu_access_token_001')
    ).toBeNull()
    expect(botToolSignInState({ folder, credentialId })).toEqual({ state: 'lost' })
    expect(await githubDeviceFlowStatus(folder)).toMatchObject({ state: 'expired' })
  })

  it('supersedes an earlier waiting flow when started again and stops polling on disconnect', async () => {
    const releases: Array<() => void> = []
    setGitHubDeviceFlowDeps({
      fetch: (url, init) => globalThis.fetch(url, init),
      now: () => clock,
      sleep: (_ms, signal) =>
        new Promise<void>((resolve) => {
          releases.push(resolve)
          signal.addEventListener('abort', () => resolve(), { once: true })
        }),
      openBrowser: async (url) => {
        openedUrls.push(url)
      },
      endpoints: fake.endpoints,
      minIntervalMs: 0
    })

    fake.deviceCodeResponse = {
      body: {
        device_code: 'secret-first',
        user_code: 'FIRST-001',
        verification_uri: GITHUB_VERIFICATION_URI,
        expires_in: 900,
        interval: 5
      }
    }
    const first = await startGitHubDeviceFlow({ folder })
    expect(first).toMatchObject({ state: 'waiting', userCode: 'FIRST-001' })

    fake.deviceCodeResponse = {
      body: {
        device_code: 'secret-second',
        user_code: 'SCND-0002',
        verification_uri: GITHUB_VERIFICATION_URI,
        expires_in: 900,
        interval: 5
      }
    }
    const second = await startGitHubDeviceFlow({ folder })
    expect(second).toMatchObject({ state: 'waiting', userCode: 'SCND-0002' })
    expect(await githubDeviceFlowStatus(folder)).toMatchObject({
      state: 'waiting',
      userCode: 'SCND-0002'
    })

    // Disconnect while waiting stops polling cleanly.
    const disconnected = await disconnectGitHub(folder)
    for (const r of releases) r()
    await Promise.resolve()
    expect(disconnected).toEqual({ state: 'disconnected' })
    expect(await githubDeviceFlowStatus(folder)).toEqual({ state: 'disconnected' })
    expect(fake.tokenHits).toHaveLength(0)
  })
})
