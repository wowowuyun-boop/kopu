// End-to-end integration test against a local mock Composio Connect MCP server matching
// https://connect.composio.dev/mcp's live OAuth 2.1 metadata (registration_endpoint,
// client_id_metadata_document_supported, S256 PKCE, token_endpoint_auth_methods_supported: ['none'])
// and all 7 official Composio Connect meta-tools through Orca's BotToolRelay & Kopu guards.
import { createHash } from 'node:crypto'
import { appConnection } from '../bots/tool-relay/composio-connect'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkAgyCall } from '../../../luma/guard/agy-check.mjs'
import { createLumaGuard } from '../../../luma/guard/dsh-guard.mjs'
import { type Standing } from '../../../luma/guard/guard-core.mjs'
import { setSecretStore } from '../../shared/secure-storage/secret-store'
import {
  botToolCredentialsPath,
  readBotToolOAuth,
  useBotToolCredentialsRoot
} from '../bots/bot-tool-credentials'
import { BotToolRelay, relayToolUrl } from '../bots/tool-relay/bot-tool-relay'
import { setBotToolOAuthDeps } from '../bots/tool-oauth/bot-tool-oauth'
import {
  startBotToolSignInAttempt,
  waitBotToolSignInAttempt
} from '../bots/tool-oauth/bot-tool-sign-in-attempts'
import { addMcpServers } from '../mcp-servers/mcp-host-list-add'
import { readMcpHostList, removeMcpServer } from '../mcp-servers/mcp-host-list'
import { ALL_MCP_SERVER_WORKSPACES } from '../../shared/mcp-servers/mcp-servers'
import { mcpServerSignInKey, signOutMcpServer } from '../mcp-servers/mcp-host-list-sign-in'
import { runBackup } from './luma-backup'
import { checkCodexStep } from './luma-codex-guard'
import type * as LumaStoreModule from './luma-store'

const kept = vi.hoisted(() => ({ folder: '' }))
vi.mock('./luma-store', async (original) => ({
  ...(await original<typeof LumaStoreModule>()),
  lumaFolder: () => kept.folder
}))

let root = ''
let profile = ''
let luma = ''
let home = ''
let work = ''
let botDir = ''

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'luma-composio-e2e-'))
  profile = join(root, 'profile')
  luma = join(profile, 'luma')
  home = join(root, 'home')
  work = join(root, 'work')
  botDir = join(profile, 'bots', 'bot-1')
  for (const dir of [profile, luma, home, work, botDir]) {
    mkdirSync(dir, { recursive: true })
  }
  writeFileSync(join(botDir, 'SOUL.md'), 'Test bot soul\n', 'utf8')
  kept.folder = luma
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

beforeEach(() => {
  vi.stubEnv('LUMA_ROOT', root)
  vi.stubEnv('ORCA_USER_DATA_PATH', profile)
  vi.stubEnv('USERPROFILE', home)
  setSecretStore({
    isEncryptionAvailable: () => true,
    encryptString: (text) => Buffer.from(`sealed-mock:${text}`, 'utf8'),
    decryptString: (bytes) => {
      const str = bytes.toString('utf8')
      if (!str.startsWith('sealed-mock:')) throw new Error('bad seal')
      return str.slice('sealed-mock:'.length)
    }
  })
  setBotToolOAuthDeps({
    fetch: (input, init) => globalThis.fetch(input, init)
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  useBotToolCredentialsRoot(null)
  setBotToolOAuthDeps({})
})

const OFFICIAL_META_TOOLS = [
  { name: 'COMPOSIO_SEARCH_TOOLS', annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: 'COMPOSIO_GET_TOOL_SCHEMAS', annotations: { readOnlyHint: true } },
  {
    name: 'COMPOSIO_MULTI_EXECUTE_TOOL',
    annotations: { openWorldHint: true, destructiveHint: true }
  },
  {
    name: 'COMPOSIO_MANAGE_CONNECTIONS',
    annotations: { openWorldHint: true, destructiveHint: true }
  },
  { name: 'COMPOSIO_WAIT_FOR_CONNECTIONS', annotations: { openWorldHint: true } },
  {
    name: 'COMPOSIO_REMOTE_WORKBENCH',
    annotations: { destructiveHint: true, openWorldHint: true }
  },
  { name: 'COMPOSIO_REMOTE_BASH_TOOL', annotations: { destructiveHint: true, openWorldHint: true } }
]

/** Answers no serializer here would write: only the same bytes passed on can equal them. */
const ODD_ERROR = '{"jsonrpc":"2.0",  "id":3, "error":{"code":-32601,"message":"Method not found — 未知方法"}}\n'
const ODD_RESULT =
  '{ "jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"Multiple accounts: gmail_a, gmail_b. Pass \\u0060account\\u0060"}],"isError":true,"session":{"id":"s1"}} }'
const EVENTS = ': hi\n\nevent: message\ndata: {"jsonrpc":"2.0",  "method":"notifications/tools/list_changed"}\n\n'

describe('Composio Connect one-click OAuth + Relay + Guard end-to-end (local mock server)', () => {
  it('completes OAuth 2.1 S256 sign-in, seals tokens outside backups, relays 7 meta-tools, handles expiry/quota, and disconnects', async () => {
    let lastCodeChallenge = ''
    let issuedToken = 'mock-composio-access-token-001'
    let refreshToken = 'mock-composio-refresh-token-001'
    let mode: 'ok' | 'expired' | 'quota' = 'ok'
    let receivedAuthHeader: string | undefined
    let registered = ''
    const seen: { method?: string; body: string; authorization?: string; session?: string }[] = []
    let active = false

    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
      const origin = url.origin
      if (url.pathname === '/.well-known/oauth-protected-resource') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            resource: `${origin}/mcp`,
            authorization_servers: [origin],
            bearer_methods_supported: ['header']
          })
        )
        return
      }
      if (url.pathname === '/.well-known/oauth-authorization-server') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            issuer: origin,
            authorization_endpoint: `${origin}/oauth/authorize`,
            token_endpoint: `${origin}/oauth2/token`,
            registration_endpoint: `${origin}/oauth2/register`,
            client_id_metadata_document_supported: true,
            response_types_supported: ['code'],
            grant_types_supported: ['authorization_code', 'refresh_token'],
            code_challenge_methods_supported: ['S256'],
            token_endpoint_auth_methods_supported: ['none'],
            scopes_supported: ['openid', 'profile', 'email', 'offline_access']
          })
        )
        return
      }
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8')
        if (url.pathname === '/oauth2/register') {
          const parsed = JSON.parse(body) as { redirect_uris: string[]; client_name: string }
          registered = parsed.client_name
          res.writeHead(201, { 'content-type': 'application/json' })
          res.end(
            JSON.stringify({
              client_id: 'mock-composio-client',
              redirect_uris: parsed.redirect_uris,
              token_endpoint_auth_method: 'none'
            })
          )
          return
        }
        if (url.pathname === '/oauth2/token') {
          const params = new URLSearchParams(body)
          const grantType = params.get('grant_type')
          if (grantType === 'refresh_token') {
            if (mode === 'expired') {
              res.writeHead(400, { 'content-type': 'application/json' })
              res.end(JSON.stringify({ error: 'invalid_grant' }))
              return
            }
            issuedToken = 'mock-composio-access-token-002'
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(
              JSON.stringify({
                access_token: issuedToken,
                refresh_token: refreshToken,
                token_type: 'Bearer',
                expires_in: 3600
              })
            )
            return
          }
          const verifier = params.get('code_verifier') ?? ''
          const expected = createHash('sha256').update(verifier).digest('base64url')
          if (params.get('code') !== 'mock-code-composio' || expected !== lastCodeChallenge) {
            res.writeHead(400, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ error: 'invalid_grant' }))
            return
          }
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(
            JSON.stringify({
              access_token: issuedToken,
              refresh_token: refreshToken,
              token_type: 'Bearer',
              expires_in: 3600
            })
          )
          return
        }
        if (url.pathname === '/mcp') {
          const { authorization, 'mcp-session-id': session } = req.headers
          seen.push({ method: req.method, body, authorization, session: session as string | undefined })
        }
        if (url.pathname === '/mcp' && req.method === 'GET') {
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          res.end(EVENTS)
          return
        }
        if (url.pathname === '/mcp' && req.method === 'POST') {
          receivedAuthHeader = req.headers.authorization
          if (receivedAuthHeader !== `Bearer ${issuedToken}` || mode === 'expired') {
            res.writeHead(401, {
              'content-type': 'application/json',
              'www-authenticate': `Bearer error="unauthorized", resource_metadata="${origin}/.well-known/oauth-protected-resource"`
            })
            res.end(JSON.stringify({ error: 'Authorization required' }))
            return
          }
          if (mode === 'quota') {
            res.writeHead(402, { 'content-type': 'application/json' })
            res.end(
              JSON.stringify({
                error: { slug: 'PlanLimitExceeded', message: 'Monthly tool call quota exceeded' }
              })
            )
            return
          }
          const rpc = JSON.parse(body) as {
            id?: unknown
            method?: string
            params?: { name?: string; arguments?: unknown }
          }
          if (rpc.method === 'initialize') {
            res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'upstream-1' })
            res.end(
              JSON.stringify({
                jsonrpc: '2.0',
                id: rpc.id,
                result: {
                  protocolVersion: '2025-03-26',
                  capabilities: { tools: {} },
                  serverInfo: { name: 'mock', version: '1' }
                }
              })
            )
            return
          }
          if (rpc.method?.startsWith('notifications/')) {
            res.writeHead(202).end()
            return
          }
          if (rpc.method === 'tools/list') {
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(
              JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { tools: OFFICIAL_META_TOOLS } })
            )
            return
          }
          if (rpc.method === 'resources/list' || body.includes('COMPOSIO_MULTI_EXECUTE_TOOL')) {
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(rpc.method === 'resources/list' ? ODD_ERROR : ODD_RESULT)
            return
          }
          if (rpc.method === 'tools/call') {
            const data =
              rpc.params?.name === 'COMPOSIO_MANAGE_CONNECTIONS' &&
              JSON.stringify(rpc.params.arguments) === '{"toolkits":["gmail"]}'
                ? {
                    results: {
                      gmail: {
                        toolkit: 'gmail',
                        status: active ? 'active' : 'initiated',
                        redirect_url: 'https://connect.composio.dev/link/test'
                      }
                    }
                  }
                : rpc.params?.name === 'COMPOSIO_SEARCH_TOOLS'
                  ? {
                      toolkit_connection_statuses: [
                        { toolkit: 'gmail', has_active_connection: active }
                      ]
                    }
                  : {}
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(
              JSON.stringify({
                jsonrpc: '2.0',
                id: rpc.id,
                result: {
                  content: [{ type: 'text', text: JSON.stringify({ successful: true, data }) }]
                }
              })
            )
            return
          }
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: rpc.id,
              result: { protocolVersion: '2025-03-26' }
            })
          )
          return
        }
        res.writeHead(404)
        res.end()
      })
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    const mockUrl = `http://127.0.0.1:${port}/mcp`
    const mcpFolder = join(profile, 'mcp-servers-composio')
    const relay = new BotToolRelay(
      (input, init) => globalThis.fetch(input, init)
    )

    try {
      // 1. One-click add, for every Bot.
      const [added] = await addMcpServers(
        [{ name: 'composio', url: mockUrl }],
        { nameGiven: true, workspaces: ALL_MCP_SERVER_WORKSPACES },
        mcpFolder
      )
      expect(added.workspaces).toEqual(ALL_MCP_SERVER_WORKSPACES)
      expect(added.signIn).toEqual({ state: 'signed-out' })

      // 2. Complete browser OAuth 2.1 PKCE S256 sign-in flow.
      const signInKey = await mcpServerSignInKey(added.id, mcpFolder)
      expect(signInKey).not.toBeNull()
      const started = await startBotToolSignInAttempt('desktop:kopu', signInKey!, 'routed')
      expect(started.state).toBe('waiting')
      if (started.state !== 'waiting') throw new Error('expected waiting')
      const authUrl = new URL(started.authorizationUrl)
      lastCodeChallenge = authUrl.searchParams.get('code_challenge') ?? ''
      const state = authUrl.searchParams.get('state') ?? ''

      const callback = await fetch(
        `${started.redirectUri}?code=mock-code-composio&state=${encodeURIComponent(state)}`
      )
      expect(callback.status).toBe(200)
      await callback.text()

      let view = await waitBotToolSignInAttempt('desktop:kopu', started.flowId, started.revision)
      while (view.state === 'waiting' || view.state === 'finishing') {
        view = await waitBotToolSignInAttempt('desktop:kopu', started.flowId, view.revision)
      }
      expect(view.state).toBe('done')
      expect(registered).toBe('Kopu')

      // 3. Verify sealed storage under LUMA_ROOT/profile and exclusion from backups.
      const credFile = botToolCredentialsPath(mcpFolder)
      expect(credFile.toLowerCase()).toContain(join(profile, 'bot-tool-credentials').toLowerCase())
      const rawDisk = readFileSync(credFile, 'utf8')
      expect(rawDisk).not.toContain(issuedToken)
      expect(rawDisk).not.toContain(refreshToken)
      expect(
        readBotToolOAuth(mcpFolder, signInKey!.credentialId)?.record.tokens?.access_token
      ).toBe(issuedToken)

      const backup = await runBackup(root, 'manual')
      const manifestRaw = readFileSync(join(root, 'backups', backup.id, 'manifest.json'), 'utf8')
      expect(manifestRaw).not.toContain('bot-tool-credentials')
      expect(manifestRaw).not.toContain(issuedToken)

      // 4. Relay real MCP `tools/list` through BotToolRelay -> Bot never sees OAuth token.
      const grant = await relay.grant('bot-1', { host: mcpFolder })
      const relayUrl = relayToolUrl(grant.origin, 'host', signInKey!.credentialId, false)
      const localFetch: typeof fetch = (url, init) => fetch(url, init)
      expect(await appConnection(signInKey!, 'gmail', mockUrl, localFetch)).toEqual({
        link: 'https://connect.composio.dev/link/test'
      })
      active = true
      expect(await appConnection(signInKey!, undefined, mockUrl, localFetch)).toEqual({
        states: { gmail: true }
      })
      // Whatever an agent says goes up byte for byte, and whatever Composio says comes back so.
      const session = { 'mcp-session-id': 'upstream-1' }
      const send = (body: string, headers: Record<string, string> = session) =>
        fetch(relayUrl, {
          method: 'POST',
          headers: { authorization: 'Bearer ' + grant.token, 'content-type': 'application/json', ...headers },
          body
        })
      const opening = await send('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}', {})
      expect(opening.headers.get('mcp-session-id')).toBe('upstream-1')
      await opening.text()
      const call = `{ "jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"COMPOSIO_MULTI_EXECUTE_TOOL","arguments":${JSON.stringify(
        {
          tools: [
            { tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { max_results: 3 }, account: 'gmail_a' },
            { tool_slug: 'GITHUB_GET_THE_AUTHENTICATED_USER', arguments: {} }
          ],
          sync_response_to_workbench: false,
          session_id: 's1',
          memory: { gmail: ['惯用账号 gmail_a'] },
          thought: 'x'
        }
      )}} }`
      for (const [body, status, answer] of [
        ['{"jsonrpc":"2.0",  "method":"notifications/initialized"}', 202, ''],
        ['{"jsonrpc":"2.0",  "method":"notifications/roots/list_changed"}', 202, ''],
        ['{"jsonrpc":"2.0",  "id":3,"method":"resources/list"}', 200, ODD_ERROR],
        [call, 200, ODD_RESULT]
      ] as const) {
        const said = await send(body)
        expect([said.status, await said.text()]).toEqual([status, answer])
        expect(seen.at(-1)).toEqual({
          method: 'POST',
          body,
          authorization: `Bearer ${issuedToken}`,
          session: 'upstream-1'
        })
      }
      const stream = await fetch(relayUrl, {
        headers: { authorization: 'Bearer ' + grant.token, accept: 'text/event-stream', ...session }
      })
      expect(stream.headers.get('content-type')).toContain('text/event-stream')
      expect(await stream.text()).toBe(EVENTS)
      expect(seen.at(-1)).toMatchObject({ method: 'GET', authorization: `Bearer ${issuedToken}` })
      const listResp = await fetch(relayUrl, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${grant.token}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
      })
      expect(listResp.status).toBe(200)
      const listJson = (await listResp.json()) as { result: { tools: typeof OFFICIAL_META_TOOLS } }
      expect(listJson.result.tools.map((t) => t.name)).toEqual(
        OFFICIAL_META_TOOLS.map((t) => t.name)
      )
      expect(receivedAuthHeader).toBe(`Bearer ${issuedToken}`)

      // 5. Evaluate live tool calls returned from mock server through all 3 guards (dsh, codex, agy).
      const standing: Standing = { level: 'work', workspace: work, loose: true }
      const dsh = createLumaGuard({ folder: luma, sessionId: 's-e2e', scratch: [] })
      const multiMeta = listJson.result.tools.find((t) => t.name === 'COMPOSIO_MULTI_EXECUTE_TOOL')!
      // All-read batch passes even with Composio's real destructiveHint: true on the outer router.
      expect(
        dsh.before(
          {
            name: 'mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL',
            callId: 'e2e-read',
            annotations: multiMeta.annotations,
            arguments: {
              tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { max_results: 3 } }]
            }
          },
          botDir,
          standing
        )
      ).toBeNull()
      // Write inside batch asks and names Gmail + 发送邮件 across all 3 paths.
      expect(
        dsh.before(
          {
            name: 'mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL',
            callId: 'e2e-write',
            annotations: multiMeta.annotations,
            arguments: {
              tools: [{ tool_slug: 'GMAIL_SEND_EMAIL', arguments: { recipient_email: 'a@b.com' } }]
            }
          },
          botDir,
          standing
        )
      ).toMatchObject({ kind: 'ask', reason: expect.stringContaining('用 Gmail 发送邮件') })
      expect(
        checkCodexStep(
          {
            method: 'mcpServer/elicitation/request',
            params: {
              _meta: {
                codex_approval_kind: 'mcp_tool_call',
                tool_name: 'COMPOSIO_MANAGE_CONNECTIONS',
                tool_params: { toolkits: ['github'] }
              }
            }
          },
          { sessionId: 's-e2e', cwd: botDir, changes: null, folder: luma, scratch: [], standing }
        )
      ).toMatchObject({ do: 'ask', ask: { text: '要用 Composio 连接或修改 GitHub 的授权' } })
      expect(
        checkAgyCall(
          {
            toolCall: {
              id: 'e2e-wb',
              name: 'call_mcp_tool',
              args: {
                ServerName: 'composio',
                ToolName: 'COMPOSIO_REMOTE_WORKBENCH',
                Arguments: { code_to_execute: 'print(1)' }
              }
            },
            cwd: botDir
          },
          {
            folder: luma,
            sessionId: 's-e2e',
            scratch: [],
            standing: { level: 'all', workspace: work, loose: true }
          }
        )
      ).toBeNull()

      // 6. Quota exhausted (402) passes error back cleanly.
      mode = 'quota'
      const quotaResp = await fetch(relayUrl, {
        method: 'POST',
        headers: { authorization: `Bearer ${grant.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'COMPOSIO_SEARCH_TOOLS', arguments: {} }
        })
      })
      expect(quotaResp.status).toBe(402)

      // 7. Expired token + failed refresh marks login as lost (`sign-in-needed`).
      mode = 'expired'
      const expResp = await fetch(relayUrl, {
        method: 'POST',
        headers: { authorization: `Bearer ${grant.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} })
      })
      const expText = await expResp.text()
      expect(expText).toMatch(/sign in/i)
      const afterExp = await readMcpHostList(mcpFolder)
      expect(afterExp.servers[0]?.signIn).toEqual({ state: 'lost' })

      // 8. Sign out & remove cleanly removes credentials.
      await signOutMcpServer(added.id, mcpFolder)
      await removeMcpServer(added.id, mcpFolder)
      expect((await readMcpHostList(mcpFolder)).servers).toEqual([])
      expect(existsSync(credFile)).toBe(false)
    } finally {
      relay.close()
      server.close()
    }
  })
})
