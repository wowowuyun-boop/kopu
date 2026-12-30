import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ManagedRuntimePin } from '../node-runtime/managed-runtime-release'
import { isTested, TESTED_PROGRAMS } from './luma-tested-programs'
import { replaceLostPrograms } from './luma-replace-programs'
import { testedPrograms } from './luma-user-programs'

const windows = process.platform === 'win32'
let base: string
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), '用户 程序-'))
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.resetModules()
  await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

const says = (text: string): string => (windows ? `@echo ${text}\r\n` : `#!/bin/sh\necho '${text}'\n`)
const BROKEN = windows ? '@exit /b 3\r\n' : '#!/bin/sh\nexit 3\n'
const HANGS = windows ? '@"%SystemRoot%\\System32\\ping.exe" -n 30 127.0.0.1 >nul\r\n' : '#!/bin/sh\nsleep 30\n'

/** A made-up program in a folder of its own. */
async function put(folder: string, command: string, body: string): Promise<string> {
  const dir = join(base, folder)
  await mkdir(dir, { recursive: true })
  const file = join(dir, windows ? `${command}.cmd` : command)
  await writeFile(file, body)
  await chmod(file, 0o755)
  return dir
}

describe('which versions are tested', () => {
  it('holds the ends of the range and nothing past them', () => {
    expect(['1.6.2', '1.6.3', '1.6.4', '1.6.5', '1.6.4-beta.1', '2.0.0', '', 'x', null].map((v) => isTested('antigravity', v))).toEqual([
      false, true, true, false, false, false, false, false, false
    ])
    expect(['2.1.345', '2.1.346', '2.1.347', '2.1.346-beta.1'].map(v => isTested('claude', v))).toEqual([false, true, false, false])
    expect(['0.179.9', '0.180.0', '0.180.0-alpha.1', '0.180.1'].map((v) => isTested('codex', v))).toEqual([false, true, false, false])
  })
  it('is the DeepSeek Harness the package carries, and Kopu’s own copies are inside their range', () => {
    const lock = JSON.parse(readFileSync(join(__dirname, '../../../luma/providers/dsh/package-lock.json'), 'utf8'))
    expect(isTested('dsh', lock.packages['node_modules/@deepseek-ai/dsh'].version)).toBe(true)
    expect(isTested('codex', TESTED_PROGRAMS.codex.own!.version)).toBe(true)
    expect(isTested('antigravity', TESTED_PROGRAMS.antigravity.own!.version)).toBe(true)
  })
})

describe('the user’s own programs', () => {
  it('uses only one that answers with a tested version, per program, and leaves every one as it was', async () => {
    const good = await put('good', 'codex', says('codex-cli 0.180.0'))
    const folders = [
      await put('old', 'codex', says('codex-cli 0.150.0')),
      await put('new', 'codex', says('codex-cli 0.181.0')),
      await put('unreadable', 'codex', says('hello')),
      await put('broken', 'codex', BROKEN),
      await put('mixed', 'codex', says('codex-cli 0.180.0')),
      good,
      await put('google-new', 'agy', says('1.7.0')),
      await put('google', 'agy', says('1.6.3')),
      join(base, 'gone')
    ]
    await put('mixed', 'agy', says('1.0.0'))
    const before = await Promise.all(folders.slice(0, -1).map(async (dir) => readFile(join(dir, (await readdir(dir))[0]!), 'utf8')))
    expect(await testedPrograms(folders, ['codex', 'antigravity'])).toEqual({
      codex: inside(join(base, 'mixed'), 'codex'),
      antigravity: inside(join(base, 'google'), 'agy')
    })
    expect(await Promise.all(folders.slice(0, -1).map(async (dir) => readFile(join(dir, (await readdir(dir))[0]!), 'utf8')))).toEqual(before)
  })
  it('keeps tested Codex when the same folder holds an old Claude, and excludes only Claude', async () => {
    const mixed = await put('mixed-claude-codex', 'codex', says('codex-cli 0.180.0'))
    const claudeFile = join(mixed, windows ? 'claude.exe' : 'claude')
    await writeFile(claudeFile, windows ? 'old-claude' : says('2.1.100 (Claude Code)'))
    await chmod(claudeFile, 0o755)
    expect(
      await testedPrograms([mixed], ['codex', 'claude'], undefined, async (program, path) =>
        program === 'claude' ? '2.1.100' : (await import('./luma-user-programs')).askVersion(program, path)
      )
    ).toEqual({ codex: inside(mixed, 'codex') })
  })
  it('does not wait for one that never answers', async () => {
    const dir = await put('hangs', 'agy', HANGS)
    const start = Date.now()
    expect(await testedPrograms([dir], ['antigravity'], 500)).toEqual({})
    expect(Date.now() - start).toBeLessThan(10_000)
  })
})

/** A start of Kopu, with these folders found by the launcher. */
async function start(folders: string[]) {
  vi.resetModules()
  const data = join(base, 'data')
  await mkdir(join(data, 'home'), { recursive: true })
  for (const [key, value] of Object.entries({
    LUMA_MODE: 'public', LUMA_BIN: join(base, 'engine'), LUMA_USER_PROGRAMS: folders.join(delimiter),
    HOME: join(data, 'home'), USERPROFILE: join(data, 'home'), LOCALAPPDATA: join(data, 'local'), ProgramFiles: join(base, 'pf'),
    ProgramW6432: join(base, 'pf'), PATH: windows ? join(process.env.SystemRoot!, 'System32') : '/usr/bin:/bin'
  })) {
    vi.stubEnv(key, value)
  }
  // The computer running the tests may have the desktop app.
  vi.doMock('../../shared/shell/command-resolution/codex-app-launcher', async (original) => ({
    ...(await original<object>()),
    readCodexAppBinDirectoriesAsync: async () => []
  }))
  const registry = await import('../managed-agent-cli/managed-agent-cli-registry')
  const { resolveCodexCommandAsync, resolveCodexCommand } = await import('../codex-cli/command')
  const { testedClaudeProgram } = await import('./luma-user-programs')
  const { acpHostBackendInput } = await import('../acp/launch/acp-launch-command')
  const { ANTIGRAVITY_LAUNCH_SPEC } = await import('../antigravity/antigravity-acp-launch-spec')
  const { hostShellEnvironment } = await import('../runtime/agent-session/environment/structured-agent-shell-environment')
  return {
    registry,
    codex: resolveCodexCommandAsync,
    codexNow: resolveCodexCommand,
    claude: testedClaudeProgram,
    google: async () => {
      const env = (await hostShellEnvironment()) as Record<string, string>
      return acpHostBackendInput(ANTIGRAVITY_LAUNCH_SPEC, env, data, {})
    }
  }
}
const inside = (dir: string, command: string) => join(dir, windows ? `${command}.cmd` : command)

describe('a start of Kopu', () => {
  it('runs a tested one, but not before its version is known', async () => {
    const dir = await put('good', 'codex', says('codex-cli 0.180.0'))
    const kopu = await start([dir])
    expect(kopu.codexNow()).toBe('codex')
    expect(await kopu.codex()).toBe(inside(dir, 'codex'))
    expect(kopu.codexNow()).toBe(inside(dir, 'codex'))
  })
  it('moves to its own copy when the user’s was updated or removed, with the same sign-in and conversations', async () => {
    const dir = await put('google', 'agy', says('1.6.4'))
    const first = await (await start([dir])).google()
    expect(first?.command).toBe(inside(dir, 'agy'))
    const own = join(base, 'data', 'agent-runtimes', 'agy-cli', '1.6.4')
    for (const change of [() => put('google', 'agy', says('1.9.0')), () => rm(dir, { recursive: true })]) {
      await change()
      const kopu = await start([dir])
      expect((await kopu.google())?.command).toBe('agy')
      kopu.registry.rememberManagedAgentRelease('antigravity', own)
      const next = await kopu.google()
      expect(next?.command).toBe(join(own, 'agy.exe'))
      // Where agy keeps its sign-in and conversations is the home it is given.
      expect([next?.homePath, next?.stateDirectory]).toEqual([first?.homePath, first?.stateDirectory])
    }
  })
  it('never falls back on an untested one by its bare name', async () => {
    const dir = await put('new', 'codex', says('codex-cli 0.199.0'))
    const kopu = await start([dir])
    expect(await kopu.codex()).toBe('codex')
    expect(process.env.PATH).not.toContain(dir)
  })
  it('uses tested Codex from a folder that also holds an old Claude or old Antigravity, without using the old sibling', async () => {
    const dir = await put('shared-bin', 'codex', says('codex-cli 0.180.0'))
    await put('shared-bin', 'agy', says('1.0.0'))
    const claudeFile = join(dir, windows ? 'claude.exe' : 'claude')
    await writeFile(claudeFile, windows ? 'old-claude' : says('2.1.100 (Claude Code)'))
    await chmod(claudeFile, 0o755)
    const kopu = await start([dir])
    expect(await kopu.codex()).toBe(inside(dir, 'codex'))
    expect(await kopu.claude()).toBeNull()
    expect((await kopu.google())?.command).toBe('agy')
    expect(process.env.PATH).not.toContain(dir)
  })
})

describe.runIf(windows)('Kopu’s own copy', () => {
  // Stands in for the archive: one file that answers a version. Windows runs it only as a .cmd.
  async function own(version = '1.6.4', served = version) {
    const [expectedBody, body] = [version, served].map((said) => Buffer.from(says(said)))
    const { registry } = await start([])
    const { ManagedRuntimeInstallation } = await import('../node-runtime/managed-runtime-installation')
    const { requireRuntimeAnswersVersion } = await import('../node-runtime/managed-runtime-version-check')
    const { runtime } = registry.managedAgentCli('antigravity')
    const pin = {
      ...runtime.pin()!, version, url: 'https://google.test/agy.cmd', archiveBytes: expectedBody!.length, executables: ['agy.cmd'],
      archiveSha512: createHash('sha512').update(expectedBody!).digest('hex')
    } as ManagedRuntimePin
    const asked: string[] = []
    const run = new ManagedRuntimeInstallation(
      'antigravity',
      {
        ...runtime,
        pin: () => pin,
        validate: (folder, { version: expected }, signal) =>
          requireRuntimeAnswersVersion(join(folder, 'agy.cmd'), 'Antigravity', expected, (said) => said === expected, signal)
      },
      {
        dataDirectory: join(base, 'data'), program: 'cli', findExternal: async () => false, hostHasBuild: () => true,
        fence: (work) => work(),
        fetcher: async (url) => {
          asked.push(String(url))
          return new Response(new Uint8Array(body!), { headers: { 'content-length': String(body!.length) } })
        }
      }
    )
    return { run, asked }
  }
  async function ended(run: Awaited<ReturnType<typeof own>>['run']) {
    for (;;) {
      const { operation } = await run.status(false)
      if (operation && ['succeeded', 'failed', 'cancelled'].includes(operation.phase)) {
        return operation
      }
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }

  it.each(['codex','antigravity'] as const)('requests only the tested asset on a first %s install', async (agent) => {
    const { registry } = await start([])
    const { ManagedRuntimeInstallation } = await import('../node-runtime/managed-runtime-installation')
    const { setMainHttpClient, getMainHttpClient } = await import('../network/http-client')
    const asked: string[] = []
    const previous = getMainHttpClient()
    const fetcher = async (url: string) => {
      asked.push(String(url))
      return new Response(null, { status: 403 })
    }
    setMainHttpClient({ ...previous, fetch: fetcher })
    try {
      const run = new ManagedRuntimeInstallation(agent, registry.managedAgentCli(agent).runtime, {
        dataDirectory: join(base, 'data'), program: 'cli', findExternal: async () => false, hostHasBuild: () => true, fence: (work) => work()
      })
      await run.status()
      await run.lookUp()
      run.install()
      expect(await ended(run)).toMatchObject({ phase: 'failed' })
      expect(asked).toEqual([agent === 'codex'
        ? 'https://github.com/openai/codex/releases/download/rust-v0.180.0/codex-package-x86_64-pc-windows-msvc.tar.gz'
        : 'https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-4620199824064512/windows-x64/cli_windows_x64.exe'])
    } finally {
      setMainHttpClient(previous)
    }
  })

  it('is pinned to the tested build and follows nothing newer', async () => {
    const { registry } = await start([])
    for (const agent of ['codex', 'antigravity', 'claude'] as const) {
      const { runtime } = registry.managedAgentCli(agent)
      expect(runtime.pin()).toEqual(TESTED_PROGRAMS[agent].own)
      expect(runtime.refreshPin).toBeUndefined()
    }
  })
  it('is fetched once, then found at the next start without asking', async () => {
    const first = await own()
    expect(await first.run.status()).toMatchObject({ source: null, available: true, downloadBytes: says('1.6.4').length })
    first.run.install()
    expect(await ended(first.run)).toMatchObject({ phase: 'succeeded' })
    const next = await own()
    expect(await next.run.status()).toMatchObject({ source: 'managed', installedVersion: '1.6.4' })
    await next.run.updateIfBehind()
    expect(next.asked).toEqual([])
  })
  it('does not count when it is a version nobody tested', async () => {
    // An earlier Kopu followed the newest build and left this one behind.
    const earlier = await own('1.7.0')
    earlier.run.install()
    expect(await ended(earlier.run)).toMatchObject({ phase: 'succeeded' })
    const { resolveInstalledRuntimeRelease } = await import('../node-runtime/managed-runtime-release')
    expect(resolveInstalledRuntimeRelease(join(base, 'data', 'agent-runtimes', 'agy-cli'), null).release?.version).toBe('1.7.0')
    const now = await own()
    expect(await now.run.status()).toMatchObject({ source: null, available: true, installedVersion: null })
    now.run.install()
    expect(await ended(now.run)).toMatchObject({ phase: 'succeeded' })
    expect(await now.run.status()).toMatchObject({ source: 'managed', installedVersion: '1.6.4' })
  })
  it('keeps nothing of a download that is not the tested build, and can be tried again', async () => {
    const { run } = await own('1.6.4', '9.9.9')
    run.install()
    expect(await ended(run)).toMatchObject({ phase: 'failed', error: expect.stringMatching(/checksum|didn't match|Couldn't download/) })
    expect(await readdir(join(base, 'data', 'agent-runtimes', 'agy-cli'))).toEqual([])
    expect((await run.status()).source).toBeNull()
    expect(run.install().phase).toBe('downloading')
    await ended(run)
  })
})

describe('an account that lost its program', () => {
  const installation = (source: 'external' | 'managed' | null) => ({
    status: vi.fn(async () => ({ source, available: true, operation: null })),
    subscribe: () => () => {},
    install: vi.fn(() => ({ id: `replace-${Math.random()}` }))
  })
  async function run(source: 'external' | 'managed' | null, signedIn: boolean, mode = 'public') {
    vi.stubEnv('LUMA_MODE', mode)
    const one = installation(source)
    await replaceLostPrograms(() => ({}) as never, () => one as never, async () => signedIn)
    return one.install.mock.calls.length
  }
  it('gets Kopu’s own, only when signed in, missing one, and in the package for others', async () => {
    expect(await run(null, true)).toBe(2)
    expect([await run(null, false), await run('external', true), await run('managed', true), await run(null, true, 'user')]).toEqual([0, 0, 0, 0])
  })
})
