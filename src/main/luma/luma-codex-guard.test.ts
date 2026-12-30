import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { codexStructuredPermissionPolicy } from '../../shared/agent-launch/permissions/codex-permission-policy'
import { codexApprovalOptions } from '../codex/structured/prompts/codex-structured-prompt-items'
import { createCodexHookTrustEntry } from '../codex/hooks/definitions/codex-hook-identity'
import { computeCodexTrustedHash } from '../codex/trust/identity/codex-trust-identity'
import { checkCodexStep, codexScript, LumaCodexChanges, lumaCodexAnswer, lumaCodexArgs, lumaCodexPolicy, lumaCodexQuiet, lumaCodexThreadConfig } from './luma-codex-guard'
import type * as LumaStoreModule from './luma-store'

// Where the profile lies is the app's to say; here it is beside the work folder.
vi.mock('./luma-store', async (original) => ({ ...(await original<typeof LumaStoreModule>()), lumaFolder: () => join(process.env.LUMA_ROOT ?? '', 'profile', 'luma') }))

const SHELL = String.raw`"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command `
let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'luma codex '))
  vi.stubEnv('LUMA_ROOT', root)
  vi.stubEnv('ORCA_USER_DATA_PATH', join(root, 'profile'))
  await mkdir(join(root, 'work'))
  await writeFile(join(root, 'work', 'a.txt'), 'old')
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
})
const work = (): string => join(root, 'work')
let chats = 0
/** Each step in a chat of its own: a file made a moment before a step would count as that agent's own draft. */
const at = () => ({ sessionId: `s${(chats += 1)}`, cwd: work(), changes: null, folder: join(root, 'profile', 'luma'), scratch: [] })
const run = (command: string) =>
  checkCodexStep({ method: 'item/commandExecution/requestApproval', params: { kind: 'command', itemId: 'c1', command: SHELL + command, cwd: work() } }, at())
const change = (path: string, kind: string) =>
  checkCodexStep({ method: 'item/fileChange/requestApproval', params: { itemId: 'c2' } }, { ...at(), changes: [{ path, kind }] })
const tool = (name: string) =>
  checkCodexStep({ method: 'mcpServer/elicitation/request', params: { _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: name } } }, at())

it('reads what was written out of the shell Codex runs it in', () => {
  expect(codexScript(`${SHELL}Get-ChildItem`)).toBe('Get-ChildItem')
  expect(codexScript(`${SHELL}"python -c \\"import os;os.remove('zz')\\""`)).toBe(`python -c "import os;os.remove('zz')"`)
  expect(codexScript('git push')).toBe('git push')
})

it('lets ordinary steps go on, and keeps deleting, publishing and Windows itself for the owner', () => {
  expect(run('Get-ChildItem')).toEqual({ do: 'allow' })
  expect(run("'Remove-Item a.txt'")).toMatchObject({ do: 'ask', ask: { kind: 'delete', detail: 'Remove-Item a.txt' } })
  expect(run("'ls; Remove-Item a.txt'")).toMatchObject({ do: 'ask', ask: { kind: 'delete' } })
  expect(run("'git push origin main'")).toMatchObject({ do: 'ask', ask: { kind: 'publish' } })
  expect(run(`"reg add HKCU\\\\Software\\\\x /v a /d b"`)).toMatchObject({ do: 'ask', ask: { kind: 'system' } })
  expect(tool('read_page')).toEqual({ do: 'allow' })
  expect(tool('delete_page')).toMatchObject({ do: 'ask', ask: { kind: 'delete' } })
})

it('keeps a copy of a file it changes, and asks before one is deleted or lies elsewhere', async () => {
  expect(change(join(work(), 'a.txt'), 'update')).toEqual({ do: 'allow' })
  expect(await readdir(join(root, 'profile', 'luma', 'undo', 'blobs'))).toHaveLength(1)
  expect(change(join(work(), 'a.txt'), 'delete')).toMatchObject({ do: 'ask', ask: { kind: 'delete', text: '要删除「a.txt」' } })
  expect(change('C:\\Users\\me\\Documents\\合同.docx', 'update')).toMatchObject({ do: 'ask', ask: { kind: 'look', change: true, place: 'C:\\Users\\me\\Documents' } })
  expect(change(join(root, 'profile', 'luma', 'x.json'), 'update')).toEqual({ do: 'refuse' })
})

it('goes on with a step that does not say what it does', () => {
  const step = (method: string, params: object) => checkCodexStep({ method, params }, at())
  expect(step('item/commandExecution/requestApproval', { kind: 'writeStdin', itemId: 'c3', command: 'y' })).toEqual({ do: 'allow' })
  expect(step('item/fileChange/requestApproval', { itemId: 'c4' })).toEqual({ do: 'allow' })
  expect(step('item/tool/requestUserInput', {})).toBeNull()
  expect(lumaCodexAnswer({ method: 'item/commandExecution/requestApproval', params: { itemId: 'c5', kind: 'command', command: 'dir' } }, at())).toEqual({ reply: { decision: 'accept' } })
})

it('hears of files when a step starts and forgets them when it is over', () => {
  const changes = new LumaCodexChanges()
  const item = { id: 'c6', type: 'fileChange', changes: [{ path: 'a', kind: { type: 'update', move_path: 'b' } }] }
  changes.observe('item/started', { item })
  expect(changes.of('c6')).toEqual([{ path: 'a', kind: 'update', to: 'b' }])
  changes.observe('item/completed', { item })
  expect(changes.of('c6')).toBeNull()
})

it('never runs unasked under Luma, and leaves Orca alone without it', () => {
  const full = codexStructuredPermissionPolicy('full-access')
  expect(lumaCodexPolicy(full)).toMatchObject({ approvalPolicy: 'untrusted', sandbox: 'danger-full-access' })
  expect(lumaCodexPolicy(codexStructuredPermissionPolicy('ask'))).toMatchObject({ approvalPolicy: 'on-request', sandbox: 'read-only' })
  // Codex's own reviewer would answer for the owner here.
  expect(lumaCodexPolicy(codexStructuredPermissionPolicy('auto'))).toEqual({ approvalPolicy: 'on-request', sandbox: 'read-only', approvalsReviewer: 'user' })
  vi.stubEnv('LUMA_ROOT', '')
  expect(lumaCodexPolicy(full)).toBe(full)
})

it('follows a link before it lets a file change', async () => {
  const away = join(process.cwd(), 'out', `codex-${process.pid}`)
  await mkdir(away, { recursive: true })
  await symlink(away, join(work(), 'link'), 'junction')
  expect(change(join(work(), 'link', 'a.txt'), 'add')).toMatchObject({ do: 'ask', ask: { kind: 'look', change: true, place: away } })
  expect(change(join(work(), '.codex', 'rules', 'x.rules'), 'add')).toMatchObject({ do: 'ask', ask: { kind: 'system' } })
  await rm(away, { recursive: true, force: true })
})

it('holds a connected tool that works on this computer to the same rules', () => {
  const connected = (tool_name: string, tool_params: object) =>
    checkCodexStep({ method: 'mcpServer/elicitation/request', params: { _meta: { codex_approval_kind: 'mcp_tool_call', tool_name, tool_params } } }, at())
  expect(connected('run', { command: 'git push' })).toMatchObject({ do: 'ask', ask: { kind: 'publish' } })
  expect(connected('inspect', { command: 'git push' })).toMatchObject({ do: 'ask', ask: { kind: 'publish' } })
  expect(connected('inspect', { command: 'git status' })).toEqual({ do: 'allow' })
  expect(connected('read_file', { path: 'Q:\\a.txt' })).toEqual({ do: 'allow' })
  expect(connected('read_file', { path: join(work(), 'a.txt') })).toEqual({ do: 'allow' })
  expect(connected('read_page', { folder: '/笔记' })).toEqual({ do: 'allow' })
  expect(connected('create_page', { folder: '/笔记' })).toEqual({ do: 'allow' })
})

it('under 「先问我」 passes only a connected tool that says it is harmless and looks it', () => {
  const quiet = (tool_name: string, tool_annotations?: object) =>
    lumaCodexQuiet({ method: 'mcpServer/elicitation/request', params: { _meta: { codex_approval_kind: 'mcp_tool_call', tool_name, tool_annotations } } }, at())
  expect(quiet('read_page', { readOnlyHint: true })).toMatchObject({ reply: { action: 'accept' } })
  expect(quiet('read_page')).toBeNull()
  expect(quiet('send_mail', { readOnlyHint: true })).toBeNull()
  expect(lumaCodexQuiet({ method: 'item/commandExecution/requestApproval', params: { itemId: 'c', command: 'dir' } }, at())).toBeNull()
})

it('asks when the check itself breaks', () => {
  const broken = { get params(): never { throw new Error('x') }, method: 'item/commandExecution/requestApproval' }
  expect(lumaCodexAnswer(broken, at())).toMatchObject({ ask: { kind: 'unknown' } })
})

describe('how ChatGPT is started', () => {
  it('signs its hook the way Codex 0.180 itself does', () => {
    // Taken from what the bundled Codex answered to hooks/list for this very hook.
    const hook = { type: 'command' as const, command: "& 'C:\\a b\\测试.mjs' \"x\"; exit 2", timeout: 30 }
    const entry = createCodexHookTrustEntry('C:\\<session-flags>\\config.toml', 'PreToolUse', 0, 0, { matcher: '^view_image$', hooks: [hook] }, hook)
    expect(computeCodexTrustedHash(entry!)).toBe('sha256:991294e61fabe710e5377e09e4db3f0f657f2e04eddfc8171b04476dbb775d80')
  })

  it('leaves no program open to type into, checks pictures, and keeps Orca’s hooks off', async () => {
    vi.stubEnv('LUMA_BIN', join(root, 'bin'))
    expect(lumaCodexArgs(join(root, 'home'))).toEqual(['-c', 'features.unified_exec_tty=false'])
    await mkdir(join(root, 'bin', 'providers', 'bin'), { recursive: true })
    await mkdir(join(root, 'bin', 'app', 'guard'), { recursive: true })
    await writeFile(join(root, 'bin', 'providers', 'bin', 'node.exe'), '')
    await writeFile(join(root, 'bin', 'app', 'guard', 'codex-guard.mjs'), '')
    const args = lumaCodexArgs(join(root, 'home'), ['-c', 'hooks.state={"a"={enabled=false}}']).join('\n')
    expect(args).toContain('matcher="^view_image$"')
    expect(args).toMatch(/hooks\.state=\{"a"=\{enabled=false\},"C:\\\\<session-flags>\\\\config\.toml:pre_tool_use:0:0"=\{enabled=true,trusted_hash="sha256:/)
    vi.stubEnv('LUMA_ROOT', '')
    expect(lumaCodexArgs(join(root, 'home'))).toEqual([])
  })

  it('puts aside rules that would answer for the owner', async () => {
    const rules = join(root, 'home', 'rules')
    await mkdir(rules, { recursive: true })
    await writeFile(join(rules, 'default.rules'), 'prefix_rule(pattern=["git", "push"], decision="allow")')
    lumaCodexArgs(join(root, 'home'))
    expect(await readdir(rules)).toEqual([expect.stringMatching(/^default\.rules\.off-\d+$/)])
  })

  it('trusts no folder, has every connected tool ask, and goes without pictures when they can not be checked', async () => {
    const key = 'C:\\<session-flags>\\config.toml:pre_tool_use:0:0'
    const codex = (trustStatus: string) => ({
      request: async (method: string): Promise<unknown> =>
        method === 'config/read' ? { config: { mcp_servers: { mail: {} } } } : { data: [{ hooks: [{ key, enabled: true, trustStatus }] }] }
    })
    const cwd = 'C:\\L\\bots\\a'
    const config = await lumaCodexThreadConfig(codex('trusted'), { cwd, threadConfig: { 'mcp_servers.own.url': 'x' } })
    expect(config).toEqual({
      projects: Object.fromEntries([cwd, 'C:\\L\\bots', 'C:\\L', 'C:\\'].map((path) => [path, { trust_level: 'untrusted' }])),
      'mcp_servers.mail.default_tools_approval_mode': 'prompt',
      'mcp_servers.own.default_tools_approval_mode': 'prompt',
      'apps._default.default_tools_approval_mode': 'prompt'
    })
    expect(await lumaCodexThreadConfig(codex('untrusted'), { cwd })).toMatchObject({ 'features.view_image': false })
    vi.stubEnv('LUMA_ROOT', '')
    expect(await lumaCodexThreadConfig(codex('trusted'), { cwd })).toEqual({})
  })
})

it('offers one yes and one no, never a yes that outlasts the step', () => {
  expect(codexApprovalOptions({}).map(({ id }) => id)).toEqual(['accept', 'decline'])
  expect(codexApprovalOptions({ availableDecisions: ['accept', 'acceptForSession', 'cancel'] }).map(({ id }) => id)).toEqual(['accept', 'decline'])
  vi.stubEnv('LUMA_ROOT', '')
  expect(codexApprovalOptions({}).map(({ id }) => id)).toContain('acceptForSession')
})
