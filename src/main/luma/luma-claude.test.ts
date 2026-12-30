import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { resolveClaudeLaunchPartFixture } from '../claude/structured/launch/claude-structured-launch-part.test-fixture'
import { EventEmitter } from 'node:events'
import {
  chooseClaude,
  claudeChoice,
  prepareClaudeEnv,
  claudeModels,
  hasClaudeKey,
  saveClaudeKey
} from './luma-claude'

const fake = vi.hoisted(() => ({ spawn: vi.fn(), execFile: vi.fn() }))
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  ...fake
}))
vi.mock('./luma-open-made', () => ({
  storedEnvironment: async () => ({
    USERPROFILE: 'owner',
    ANTHROPIC_API_KEY: 'foreign',
    CLAUDE_CODE_OAUTH_TOKEN: 'foreign'
  }),
  ownersEnvironment: (env: unknown) => env
}))
vi.mock('./luma-agent-proxy', () => ({
  lumaAgentProxy: async () => ({ HTTPS_PROXY: 'http://127.0.0.1:10809' })
}))
const state = vi.hoisted(() => ({ root: '', protected: true, fetch: vi.fn() }))
vi.mock('./luma-user-programs', () => ({
  testedClaudeProgram: async () => join(state.root, 'claude.exe'),
  askVersion: async () => '2.1.346'
}))
vi.mock('../network/http-client', () => ({ getMainHttpClient: () => ({ fetch: state.fetch }) }))
vi.mock('../orca-profiles/profile-storage-paths', () => ({
  getProfileUserDataPath: () => state.root
}))
vi.mock('../../shared/secure-storage/secret-store', () => ({
  getSecretStore: () => ({
    isEncryptionAvailable: () => state.protected,
    describeSealing: () => ({ kind: 'os-keychain' }),
    encryptString: (key: string) => Buffer.from(key).reverse(),
    decryptString: (value: Buffer) => value.reverse().toString()
  })
}))

it('keeps a checked key sealed, isolated from other credentials and unchanged on failure', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kopu-key-'))
  state.root = root
  vi.stubEnv('LUMA_ROOT', root)
  const key = 'sk-ant-' + 'a'.repeat(30)
  const next = 'sk-ant-' + 'b'.repeat(30)
  const valid = () => Response.json({ data: [{ id: 'claude-test', display_name: 'Claude' }] })
  try {
    expect(await hasClaudeKey()).toBe(false)
    state.fetch.mockResolvedValueOnce(valid())
    await saveClaudeKey(key)
    expect(state.fetch).toHaveBeenCalledWith(
      'https://api.anthropic.com/v1/models?limit=100',
      expect.objectContaining({
        redirect: 'error',
        headers: expect.objectContaining({ 'x-api-key': key })
      })
    )
    expect(await readFile(join(root, 'luma/anthropic-credential.json'), 'utf8')).not.toContain(key)
    expect(await claudeModels()).toEqual([{ id: 'claude-test', label: 'Claude' }])
    state.fetch.mockRejectedValueOnce(Error(next))
    await expect(saveClaudeKey(next)).rejects.not.toThrow(next)
    state.fetch.mockResolvedValueOnce(new Response(next, { status: 401 }))
    await expect(saveClaudeKey(next)).rejects.toMatchObject({ code: 'key_refused' })
    state.protected = false
    state.fetch.mockResolvedValueOnce(valid())
    await expect(saveClaudeKey(next)).rejects.toMatchObject({ code: 'key_file' })
    const env = {
      anthropic_base_url: 'untrusted',
      CLAUDE_CODE_OAUTH_TOKEN: 'token',
      HTTPS_PROXY: 'http://127.0.0.1:10809'
    }
    const record = {
      ...agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId: 'sess-kopu-key' })),
      provider: 'claude',
      providerHandleChain: [],
      accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: join(root, 'foreign') }
    }
    const resolved = await resolveClaudeLaunchPartFixture(
      record,
      { cwd: root, providerHandle: null },
      {
        resolveLaunchArgs: () => ['--settings', 'foreign', '--dangerously-skip-permissions'],
        resolveAuthPolicy: () => {
          throw Error('unexpected login')
        }
      }
    )
    expect(JSON.stringify(resolved)).not.toContain(key)
    expect(resolved.launch.pathToClaudeCodeExecutable).toBe(join(root, 'claude.exe'))
    expect(resolved.launch.options.settingSources).toEqual([])
    expect(resolved.launch.options.extraArgs).toEqual({ 'replay-user-messages': null })
    await resolved.launch.beforeSpawn?.(root, env)
    expect(env).toMatchObject({
      ANTHROPIC_API_KEY: key,
      HTTPS_PROXY: 'http://127.0.0.1:10809',
      DISABLE_AUTOUPDATER: '1',
      CLAUDE_CONFIG_DIR: join(root, 'home/.claude-kopu')
    })
    expect(env).not.toHaveProperty('anthropic_base_url')
    expect(env).not.toHaveProperty('CLAUDE_CODE_OAUTH_TOKEN')

    let loggedIn = false
    const calls: string[] = []
    fake.spawn.mockImplementation((command, args, opts) => {
      const child = new EventEmitter()
      expect(opts.stdio).toBe('ignore')
      expect(opts.env.CLAUDE_CONFIG_DIR).toBe(join(root, 'home/.claude-kopu'))
      expect(opts.env.HTTPS_PROXY).toBe('http://127.0.0.1:10809')
      expect(opts.env).not.toHaveProperty('ANTHROPIC_API_KEY')
      expect(opts.env).not.toHaveProperty('CLAUDE_CODE_OAUTH_TOKEN')
      if (opts.env.KOPU_CLAUDE_EXE) {
        expect(opts.env.USERPROFILE).toBe('owner')
        expect(opts.env.KOPU_CLAUDE_EXE).toBe(join(root, 'claude.exe'))
        expect(args.join(' ')).toContain('auth,login')
        calls.push('login')
        loggedIn = true
      } else {
        expect(command).toBe(join(root, 'claude.exe'))
        expect(args[0]).toBe('auth')
        calls.push(args[1])
        if (args[1] === 'logout') loggedIn = false
      }
      queueMicrotask(() => child.emit('exit', args[1] === 'status' && !loggedIn ? 1 : 0))
      return child
    })
    fake.execFile.mockImplementation((_command, args, opts, done) => {
      expect(args).toContain('--strict-mcp-config')
      expect(opts.env).not.toHaveProperty('ANTHROPIC_API_KEY')
      return {
        stdin: {
          on: vi.fn(),
          end: (text: string) => {
            expect(JSON.parse(text).request.subtype).toBe('list_models')
            done(
              null,
              JSON.stringify({
                type: 'control_response',
                response: {
                  subtype: 'success',
                  response: {
                    models: [
                      { value: 'claude-dynamic', displayName: 'Dynamic' },
                      { value: 'hidden', disabled: true }
                    ]
                  }
                }
              })
            )
          }
        }
      }
    })
    await chooseClaude('login')
    expect(calls).toEqual(['login', 'status'])
    expect(await claudeChoice()).toMatchObject({ loggedIn: true, saved: true, mode: 'account' })
    expect((await claudeModels()).map((m) => m.id)).toEqual(['claude-dynamic'])
    await prepareClaudeEnv(env)
    expect(env).not.toHaveProperty('ANTHROPIC_API_KEY')
    await chooseClaude('key')
    await prepareClaudeEnv(env)
    expect(env).toHaveProperty('ANTHROPIC_API_KEY', key)
    await chooseClaude('account')
    loggedIn = false
    await expect(prepareClaudeEnv(env)).rejects.toMatchObject({ code: 'auth' })
    expect(env).not.toHaveProperty('ANTHROPIC_API_KEY')
    loggedIn = true
    await chooseClaude('logout')
    expect(calls.slice(-2)).toEqual(['logout', 'status'])
    expect(await claudeChoice()).toMatchObject({ loggedIn: false, saved: true, mode: 'account' })
    await expect(prepareClaudeEnv(env)).rejects.toMatchObject({ code: 'auth' })
  } finally {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
})
