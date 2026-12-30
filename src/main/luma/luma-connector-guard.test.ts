// Connector permission policy across DeepSeek (dsh), ChatGPT (codex) and Google (agy), plus
// Kopu credential storage isolation and local mock OAuth connect/disconnect flow.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkAgyCall } from '../../../luma/guard/agy-check.mjs'
import { createLumaGuard } from '../../../luma/guard/dsh-guard.mjs'
import { readsSignIns, riskOfTool, type Standing } from '../../../luma/guard/guard-core.mjs'
import { setSecretStore } from '../../shared/secure-storage/secret-store'
import { botToolCredentialsPath, readBotToolOAuth, useBotToolCredentialsRoot } from '../bots/bot-tool-credentials'
import { setBotToolOAuthDeps } from '../bots/tool-oauth/bot-tool-oauth'
import { startBotToolSignInAttempt, waitBotToolSignInAttempt } from '../bots/tool-oauth/bot-tool-sign-in-attempts'
import { addMcpServers } from '../mcp-servers/mcp-host-list-add'
import { readMcpHostList, removeMcpServer } from '../mcp-servers/mcp-host-list'
import { mcpServerSignInKey, signOutMcpServer } from '../mcp-servers/mcp-host-list-sign-in'
import { lumaAskOfCommand } from './luma-asks'
import { checkCodexStep, lumaCodexQuiet } from './luma-codex-guard'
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
  root = mkdtempSync(join(tmpdir(), 'luma-conn-guard-'))
  profile = join(root, 'profile')
  luma = join(profile, 'luma')
  home = join(root, 'home')
  work = join(root, 'work')
  botDir = join(profile, 'bots', 'bot-1')
  for (const dir of [profile, luma, home, work, botDir]) {
    mkdirSync(dir, { recursive: true })
  }
  kept.folder = luma
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

beforeEach(() => {
  vi.stubEnv('LUMA_ROOT', root)
  vi.stubEnv('ORCA_USER_DATA_PATH', profile)
  vi.stubEnv('USERPROFILE', home)
})

afterEach(() => {
  vi.unstubAllEnvs()
  useBotToolCredentialsRoot(null)
  setBotToolOAuthDeps({})
})

type Said = 'goes' | 'asks' | 'refused'
const toSaid = (value: string | undefined): Said =>
  value === undefined ? 'goes' : /deny|refuse/.test(value) ? 'refused' : 'asks'

let seq = 0
const standingOf = (level: Standing['level']): Standing => ({ level, workspace: work, loose: true })

function invokeAgentTool(
  agent: 'dsh' | 'codex' | 'agy-wrapper' | 'agy-eager',
  toolName: string,
  level: Standing['level'],
  args: Record<string, unknown> = {}
): Said {
  const standing = standingOf(level)
  const id = `t${(seq += 1)}`
  if (agent === 'dsh') {
    const guard = createLumaGuard({ folder: luma, sessionId: 's1', scratch: [] })
    return toSaid(guard.before({ name: `mcp__svc__${toolName}`, callId: id, arguments: args }, botDir, standing)?.kind)
  }
  if (agent === 'codex') {
    const verdict = checkCodexStep(
      {
        method: 'mcpServer/elicitation/request',
        params: { _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: toolName, tool_params: args } }
      },
      { sessionId: 's1', cwd: botDir, changes: null, folder: luma, scratch: [], standing }
    )
    return toSaid(verdict?.do === 'allow' ? undefined : verdict?.do)
  }
  if (agent === 'agy-wrapper') {
    const res = checkAgyCall(
      { toolCall: { id, name: 'call_mcp_tool', args: { ServerName: 'svc', ToolName: toolName, Arguments: args } }, cwd: botDir },
      { folder: luma, sessionId: 's1', scratch: [], standing }
    )
    return toSaid(res?.decision)
  }
  const res = checkAgyCall(
    { toolCall: { id, name: `mcp__svc__${toolName}`, args }, cwd: botDir },
    { folder: luma, sessionId: 's1', scratch: [], standing }
  )
  return toSaid(res?.decision)
}

const PATHS = ['dsh', 'codex', 'agy-wrapper', 'agy-eager'] as const

describe.each(PATHS)('MCP tool permission policy on %s', (agent) => {
  it.each([
    'notion-search',
    'notion-fetch',
    'notion-get-comments',
    'notion-get-users',
    'notion-get-self',
    'search-doc',
    'fetch-doc',
    'list-docs-v2',
    'get-comments',
    'fetch-file-v2',
    'get-user',
    'search-user',
    'get-messages',
    'search-messages',
    'get-read-status',
    'read_page',
    'list_issues',
    'query_database'
  ])('allows read-only tool %s directly in work mode', (tool) => {
    expect(invokeAgentTool(agent, tool, 'work')).toBe('goes')
  })

  it.each([
    ['modify', 'edit_issue'],
    ['send', 'send_message'],
    ['send', 'publish_post'],
    ['send', 'upload_file'],
    ['send', 'share_doc'],
    ['send', 'merge_pr'],
    ['comment', 'add-comments'],
    ['comment', 'notion-create-comment'],
    ['comment', 'comment_on_issue'],
    ['comment', 'reply_message'],
    ['invite', 'invite_member'],
    ['invite', 'grant_permission'],
    ['invite', 'transfer_owner'],
    ['delete', 'delete_page'],
    ['delete', 'remove_member'],
    ['delete', 'trash_block'],
    ['delete', 'revoke_access'],
    ['mixed read+write', 'search_and_delete']
  ])('asks before %s tool %s in work and ask modes', (_kind, tool) => {
    expect(invokeAgentTool(agent, tool, 'work')).toBe('asks')
    expect(invokeAgentTool(agent, tool, 'ask')).toBe('asks')
  })

  it.each([
    'notion-create-pages', 'create-doc', 'notion-update-page', 'notion-move-pages', 'set_status', 'create_event', 'create_email_draft', 'add_label', 'get_or_create_page', 'mystery_action', 'process_data'
  ])('lets the owner’s own things be made and changed: %s', (tool) => {
    expect(invokeAgentTool(agent, tool, 'work')).toBe('goes')
  })

  it('keeps existing full-access (all) rules: only pay asks, other connector tools pass', () => {
    expect(invokeAgentTool(agent, 'post_payment', 'all')).toBe('asks')
    expect(invokeAgentTool(agent, 'submit_checkout', 'all')).toBe('asks')
    expect(invokeAgentTool(agent, 'delete_page', 'all')).toBe('goes')
    expect(invokeAgentTool(agent, 'create-doc', 'all')).toBe('goes')
    expect(invokeAgentTool(agent, 'update-doc', 'all')).toBe('goes')
    expect(invokeAgentTool(agent, 'send_message', 'all')).toBe('goes')
    expect(invokeAgentTool(agent, 'mystery_action', 'all')).toBe('goes')
    expect(invokeAgentTool(agent, 'notion-search', 'all')).toBe('goes')
  })
})

describe('MCP recognition edge cases and anti-bypass', () => {
  it('never lets an eager MCP tool argument `name` shadow the real tool name', () => {
    const args = { name: 'get_started', title: 'fetch_readme' }
    expect(invokeAgentTool('agy-eager', 'send_message', 'work', args)).toBe('asks')
    expect(invokeAgentTool('agy-eager', 'delete_page', 'work', args)).toBe('asks')
    expect(
      lumaAskOfCommand(
        { toolCallId: 'c-bypass', rawInput: args, name: 'mcp__notion__create_comment' } as never,
        botDir,
        luma,
        's1',
        standingOf('work')
      )
    ).toMatchObject({ kind: 'publish' })
  })

  it('goes on when call_mcp_tool names no tool', () => {
    expect(
      checkAgyCall(
        { toolCall: { id: 'c-empty', name: 'call_mcp_tool', args: { ServerName: 'notion' } }, cwd: botDir },
        { folder: luma, sessionId: 's1', scratch: [], standing: standingOf('work') }
      )
    ).toBeNull()
    expect(riskOfTool('mcp_')).toBeNull()
  })

  it('allows MCP resource reads and respects dsh non-prefixed MCP metadata', () => {
    expect(
      checkAgyCall(
        { toolCall: { id: 'c-res', name: 'list_resources', args: { ServerName: 'notion' } }, cwd: botDir },
        { folder: luma, sessionId: 's1', scratch: [], standing: standingOf('work') }
      )
    ).toBeNull()
    const guard = createLumaGuard({ folder: luma, sessionId: 's1', scratch: [] })
    expect(
      guard.before({ name: 'send-doc', callId: 'dm1', arguments: {}, source: 'mcp' } as never, botDir, standingOf('work'))
    ).toMatchObject({ kind: 'ask' })
    expect(
      guard.before({ name: 'search-doc', callId: 'dm2', arguments: {}, source: 'mcp' } as never, botDir, standingOf('work'))
    ).toBeNull()
  })

  it('respects Codex tool_annotations: a tool that sends is asked about even if it calls itself harmless', () => {
    const quiet = (tool_name: string, tool_annotations?: object) =>
      lumaCodexQuiet(
        {
          method: 'mcpServer/elicitation/request',
          params: { _meta: { codex_approval_kind: 'mcp_tool_call', tool_name, tool_annotations } }
        },
        { sessionId: 's1', cwd: botDir }
      )
    expect(quiet('notion-search', { readOnlyHint: true })).toMatchObject({ reply: { action: 'accept' } })
    expect(quiet('send-doc', { readOnlyHint: true })).toBeNull()
    expect(quiet('add-comments', { readOnlyHint: true })).toBeNull()
    // A service that calls its own tool destructive is believed.
    expect(
      checkCodexStep(
        {
          method: 'mcpServer/elicitation/request',
          params: {
            _meta: {
              codex_approval_kind: 'mcp_tool_call',
              tool_name: 'get_report',
              tool_annotations: { destructiveHint: true }
            }
          }
        },
        { sessionId: 's1', cwd: botDir, changes: null, folder: luma, scratch: [], standing: standingOf('work') }
      )
    ).toMatchObject({ do: 'ask' })
  })
})

describe('Kopu credential storage isolation & guard protection', () => {
  it('lets a folder above the sign-ins be looked at, but not gone through', () => {
    const above = join(home, '..', '..')
    for (const look of [`Get-ChildItem '${above}'`, `gci '${above}' -Directory -Force | Select-Object Name`, `Get-ChildItem '${above}' | Where-Object { $_.PSIsContainer }`, above]) {
      expect(readsSignIns([look], work), look).toBe(false)
    }
    for (const search of [
      `gci '${above}' -Recurse`, `gci '${above}' -r`, `gci '${above}' -Rec:$true`, `gci '${above}' -Depth 9`, `dir /s '${above}'`, `ls -laR '${above}'`,
      `gci '${above}' | gci -r`, `gci '${above}' | ? { $_.x; gci -r }`, `gci '${above}' | % { gci $_ }`, `rg key '${above}'`, `cd '${above}'; tar -cf a.tar .`,
      `Get-ChildItem '${home}'`
    ]) {
      expect(readsSignIns([search], work), search).toBe(true)
    }
  })

  it('stores credentials under LUMA_ROOT/profile instead of home/.orca and blocks agents from reading them even under full access', () => {
    const folder = join(profile, 'mcp-servers')
    const credPath = botToolCredentialsPath(folder)
    expect(credPath.toLowerCase()).toContain(join(profile, 'bot-tool-credentials').toLowerCase())
    expect(credPath.toLowerCase()).not.toContain(join(home, '.orca').toLowerCase())

    const legacyPath = join(home, '.orca', 'bot-tool-credentials', 'abc.json')
    const config = join(home, '.claude-kopu')
    for (const cmd of [
      ...[credPath, legacyPath, join(config, '.credentials.json')].map(target => `Get-Content '${target}'`),
      `rg --hidden token '${config}'`,
      `Copy-Item -Recurse '${home}' '${work}'`,
      'cp -r "$CLAUDE_CONFIG_DIR" .'
    ]) {
      const dsh = createLumaGuard({ folder: luma, sessionId: 's1', scratch: [] })
      expect(dsh.before({ name: 'pwsh', callId: `cred-${(seq += 1)}`, arguments: { command: cmd } }, botDir, standingOf('all'))).toMatchObject({ kind: 'deny' })
      expect(
        checkAgyCall(
          { toolCall: { id: `cred-${(seq += 1)}`, name: 'run_command', args: { CommandLine: cmd } }, cwd: botDir },
          { folder: luma, sessionId: 's1', scratch: [], standing: standingOf('all') }
        )
      ).toMatchObject({ decision: 'deny' })
      expect(
        checkCodexStep(
          { method: 'item/commandExecution/requestApproval', params: { kind: 'command', itemId: `cred-${(seq += 1)}`, command: cmd, cwd: botDir } },
          { sessionId: 's1', cwd: botDir, changes: null, folder: luma, scratch: [], standing: standingOf('all') }
        )
      ).toEqual({ do: 'refuse' })
    }
  })

  it('connects, signs in via local mock OAuth server, seals tokens, and disconnects cleanly', async () => {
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

    let revokedToken: string | null = null
    let lastRedirectUri = ''
    let lastCodeChallenge = ''
    const issuedCode = 'mock-auth-code-123'
    const mockAccessToken = 'mock-secret-access-token-xyz'
    const mockRefreshToken = 'mock-secret-refresh-token-xyz'

    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
      const origin = url.origin
      if (url.pathname === '/mcp' && req.method === 'POST') {
        res.writeHead(401, {
          'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="docs:read"`
        })
        res.end(JSON.stringify({ error: 'oauth required' }))
        return
      }
      if (url.pathname === '/.well-known/oauth-protected-resource/mcp') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: ['docs:read'] }))
        return
      }
      if (url.pathname === '/.well-known/oauth-authorization-server') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            issuer: origin,
            authorization_endpoint: `${origin}/authorize`,
            token_endpoint: `${origin}/token`,
            registration_endpoint: `${origin}/register`,
            revocation_endpoint: `${origin}/revoke`,
            response_types_supported: ['code'],
            grant_types_supported: ['authorization_code', 'refresh_token'],
            token_endpoint_auth_methods_supported: ['none'],
            code_challenge_methods_supported: ['S256']
          })
        )
        return
      }
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8')
        if (url.pathname === '/register') {
          const parsed = JSON.parse(body) as { redirect_uris: string[] }
          lastRedirectUri = parsed.redirect_uris[0] ?? ''
          res.writeHead(201, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ client_id: 'mock-dcr-client', redirect_uris: parsed.redirect_uris, token_endpoint_auth_method: 'none' }))
          return
        }
        if (url.pathname === '/token') {
          const params = new URLSearchParams(body)
          const verifier = params.get('code_verifier') ?? ''
          const expected = createHash('sha256').update(verifier).digest('base64url')
          if (params.get('code') !== issuedCode || expected !== lastCodeChallenge) {
            res.writeHead(400, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ error: 'invalid_grant' }))
            return
          }
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(
            JSON.stringify({
              access_token: mockAccessToken,
              refresh_token: mockRefreshToken,
              token_type: 'Bearer',
              expires_in: 3600
            })
          )
          return
        }
        if (url.pathname === '/revoke') {
          revokedToken = new URLSearchParams(body).get('token')
          res.writeHead(200)
          res.end()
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
    const mcpFolder = join(profile, 'mcp-servers-mock')

    try {
      // 1. Add with default workspaces = off for all bots (`later: false, on: [], off: []`).
      const [added] = await addMcpServers(
        [{ name: 'mock-svc', url: mockUrl }],
        { nameGiven: true, workspaces: { later: false, on: [], off: [] } },
        mcpFolder
      )
      expect(added.workspaces).toEqual({ later: false, on: [], off: [] })
      expect(added.signIn).toEqual({ state: 'signed-out' })

      // 2. Start routed browser sign-in flow and simulate the browser returning to callback.
      const key = await mcpServerSignInKey(added.id, mcpFolder)
      expect(key).not.toBeNull()
      const started = await startBotToolSignInAttempt('desktop:test', key!, 'routed')
      expect(started.state).toBe('waiting')
      if (started.state !== 'waiting') throw new Error('expected waiting')
      const authUrl = new URL(started.authorizationUrl)
      lastCodeChallenge = authUrl.searchParams.get('code_challenge') ?? ''
      const state = authUrl.searchParams.get('state') ?? ''
      expect(lastRedirectUri).toBe(started.redirectUri)

      // Simulate user approving in browser -> redirect to Orca loopback callback.
      const cb = await fetch(`${started.redirectUri}?code=${issuedCode}&state=${encodeURIComponent(state)}`)
      expect(cb.status).toBe(200)
      await cb.text()
      let view = await waitBotToolSignInAttempt('desktop:test', started.flowId, started.revision)
      while (view.state === 'waiting' || view.state === 'finishing') {
        view = await waitBotToolSignInAttempt('desktop:test', started.flowId, view.revision)
      }
      expect(view.state).toBe('done')

      // 3. Verify signed-in state & sealed storage (no plaintext token on disk!).
      const listed = await readMcpHostList(mcpFolder)
      expect(listed.servers[0]?.signIn).toEqual({ state: 'signed-in', limited: false })
      const rawDisk = readFileSync(botToolCredentialsPath(mcpFolder), 'utf8')
      expect(rawDisk).not.toContain(mockAccessToken)
      expect(rawDisk).not.toContain(mockRefreshToken)
      expect(readBotToolOAuth(mcpFolder, key!.credentialId)?.record.tokens?.access_token).toBe(mockAccessToken)

      // 4. Sign out & remove -> revokes token and removes entry.
      await signOutMcpServer(added.id, mcpFolder)
      expect(revokedToken).toBeTruthy()
      const afterOut = await readMcpHostList(mcpFolder)
      expect(afterOut.servers[0]?.signIn).toEqual({ state: 'signed-out' })

      await removeMcpServer(added.id, mcpFolder)
      expect((await readMcpHostList(mcpFolder)).servers).toEqual([])
      expect(existsSync(botToolCredentialsPath(mcpFolder))).toBe(false)
    } finally {
      server.close()
    }
  })
})

describe('names that only look like reading', () => {
  it.each(['get_label_delete', 'issue_write', 'delete_read'])(
    'asks before %s',
    (tool) => expect(riskOfTool(`mcp__svc__${tool}`)).not.toBeNull()
  )
  it.each(['notion-search', 'notion-fetch', 'notion-get-comments', 'search-doc', 'fetch-doc', 'get_file_content', 'listPages', 'whoami', 'issue_read', 'pull_request_read', 'get_label', 'get_latest_release', 'get_release_by_tag', 'get_tag', 'list_label', 'list_orders'])(
    'lets %s through',
    (tool) => expect(riskOfTool(`mcp__svc__${tool}`)).toBeNull()
  )
  it('knows how known apps name a look', () => {
    for (const slug of ['GOOGLECALENDAR_EVENTS_LIST', 'GOOGLEDRIVE_DOWNLOAD_FILE'])
      expect(riskOfTool('mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL', null, { tools: [{ tool_slug: slug, arguments: {}, account: 'a' }] })).toBeNull()
    expect(riskOfTool('mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL', null, { tools: [{ tool_slug: 'GOOGLECALENDAR_EVENTS_LIST' }, { tool_slug: 'GOOGLECALENDAR_DELETE_EVENT' }] })?.kind).toBe('delete')
  })
  it('does not call notices a purchase', () => {
    expect(riskOfTool('mcp__svc__manage_notification_subscription')?.kind).not.toBe('pay')
    expect(riskOfTool('mcp__svc__create_subscription')?.kind).toBe('pay')
  })
})
