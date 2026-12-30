import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setMainHttpClient } from '../network/http-client'
import { acpHostBackendInput } from '../acp/launch/acp-launch-command'
import { rememberManagedAgentRelease } from '../managed-agent-cli/managed-agent-cli-registry'
import { ManagedRuntimeInstallation } from '../node-runtime/managed-runtime-installation'
import { followLatestRelease } from '../node-runtime/managed-runtime-latest-release'
import { resolveAntigravityHostProgram } from '../rate-limits/providers/antigravity/antigravity-usage-host-program'
import { ANTIGRAVITY_LAUNCH_SPEC } from './antigravity-acp-launch-spec'
import { agyWindowsManifest, AGY_MANAGED_CLI, latestAgy } from './agy-managed-runtime'

const URL_OK = 'https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-1/windows-x64/cli_windows_x64.exe'
// Stands in for agy.exe: answers its version, as the check after a download asks.
const PROGRAM = Buffer.from('#!/bin/sh\necho 1.6.4\n')
const SUM = createHash('sha512').update(PROGRAM).digest('hex')
let data: string
let asked: string[]
let manifest: object
let body: Buffer

beforeEach(async () => {
  data = await mkdtemp(join(tmpdir(), '名字 有空格-'))
  asked = []
  manifest = { version: '1.6.4', url: URL_OK, sha512: SUM.toUpperCase() }
  body = PROGRAM
  setMainHttpClient({
    proxySession: () => null,
    fetch: async (url, init) => {
      asked.push(`${init?.method ?? 'GET'} ${url}`)
      return url.endsWith('.json')
        ? Response.json(manifest)
        : new Response(init?.method === 'HEAD' ? null : new Uint8Array(body), { headers: { 'content-length': String(body.length) } })
    }
  })
})
afterEach(async () => {
  setMainHttpClient(null)
  vi.unstubAllEnvs()
  await rm(data, { recursive: true, force: true })
})

function installation(told: (folder: string | null) => void = () => {}): ManagedRuntimeInstallation {
  return new ManagedRuntimeInstallation(
    'antigravity',
    { ...AGY_MANAGED_CLI.runtime, ...followLatestRelease((signal) => latestAgy('https://google.test/windows_amd64.json', signal)) },
    { dataDirectory: data, program: 'cli', findExternal: async () => false, hostHasBuild: () => true, onRelease: told, fence: (work) => work() }
  )
}
async function ended(run: ManagedRuntimeInstallation): Promise<{ phase: string; error?: string }> {
  for (;;) {
    const { operation } = await run.status(false)
    if (operation && ['succeeded', 'failed', 'cancelled'].includes(operation.phase)) {
      return operation
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

it('is Google’s own Windows build', () => {
  expect(agyWindowsManifest('win32', 'x64')).toMatch(/^https:\/\/antigravity-cli-auto-updater-[\w.-]+\.run\.app\/manifests\/windows_amd64\.json$/)
  expect(agyWindowsManifest('win32', 'arm64')).toMatch(/windows_arm64\.json$/)
  expect([agyWindowsManifest('win32', 'ia32'), agyWindowsManifest('linux', 'x64')]).toEqual([null, null])
})

describe('takes nothing from anywhere else', () => {
  it.each([
    ['another site', 'https://example.com/antigravity-public/antigravity-cli/agy.exe'],
    ['out of the folder', `${URL_OK.split('1.6.4')[0]}../other/agy.exe`],
    ['no encryption', URL_OK.replace('https:', 'http:')],
    ['not a program', URL_OK.replace('.exe', '.zip')]
  ])('%s', async (_what, url) => {
    manifest = { ...manifest, url }
    await expect(latestAgy('https://google.test/a.json')).rejects.toThrow()
    expect(asked).toHaveLength(1)
  })
  it('nor without a checksum', async () => {
    manifest = { version: '1.6.4', url: URL_OK }
    await expect(latestAgy('https://google.test/a.json')).rejects.toThrow()
  })
})

// The program is a shell script here, which Windows does not run.
describe.skipIf(process.platform === 'win32')('fetched for a user who has none', () => {
  it('says its size first, then lands whole in Lumako’s own folder', async () => {
    const folders: (string | null)[] = []
    const run = installation((folder) => folders.push(folder))
    await run.lookUp()
    expect(await run.status(false)).toMatchObject({ source: null, downloadBytes: PROGRAM.length, operation: null })
    expect(run.install().id).toBe(run.install().id)
    expect(await ended(run)).toMatchObject({ phase: 'succeeded' })
    const folder = join(data, 'agent-runtimes', 'agy-cli', '1.6.4')
    expect(folders.at(-1)).toBe(folder)
    expect(existsSync(AGY_MANAGED_CLI.executable(folder))).toBe(true)
    expect(await run.status()).toMatchObject({ source: 'managed', installedVersion: '1.6.4' })
    // Another start finds it without asking anyone.
    asked = []
    expect(await installation().status()).toMatchObject({ source: 'managed' })
    expect(asked).toEqual([])
  })
  it('is what signing in, chats and usage find, the user’s own first', async () => {
    const run = installation()
    run.install()
    await ended(run)
    const env = { PATH: join(data, 'bin'), HOME: data }
    const found = async (): Promise<string | undefined> => (await acpHostBackendInput(ANTIGRAVITY_LAUNCH_SPEC, env, data, {}))?.command
    const fetched = join(data, 'agent-runtimes', 'agy-cli', '1.6.4', 'agy.exe')
    // Before the list of fetched programs is read at a start, and after.
    expect(await found()).toBe(fetched)
    rememberManagedAgentRelease('antigravity', join(fetched, '..'))
    expect(await found()).toBe(fetched)
    const searched: string[] = []
    await resolveAntigravityHostProgram('agy', {
      platform: 'linux',
      env,
      resolveCommand: async (_command, options) => {
        searched.push(...(options?.env?.PATH ?? '').split(':'))
        return null
      }
    })
    expect(searched.at(-1)).toBe(join(fetched, '..'))
    await mkdir(env.PATH)
    await writeFile(join(env.PATH, 'agy'), PROGRAM)
    await chmod(join(env.PATH, 'agy'), 0o755)
    expect(await found()).toBe(join(env.PATH, 'agy'))
    rememberManagedAgentRelease('antigravity', null)
  })
})

it('keeps and runs nothing whose checksum is off', async () => {
  manifest = { ...manifest, sha512: '0'.repeat(128) }
  const run = installation()
  run.install()
  expect(await ended(run)).toMatchObject({ phase: 'failed', error: expect.stringMatching(/checksum|didn't match/) })
  expect(await readdir(join(data, 'agent-runtimes', 'agy-cli'))).toEqual([])
  expect((await run.status()).source).toBeNull()
})

it('goes only through the user’s proxy, and fails when that is down', async () => {
  setMainHttpClient(null)
  const through: string[] = []
  const proxy = createServer((request, response) => {
    through.push(request.url ?? '')
    response.writeHead(502).end()
  })
  proxy.on('connect', (request, socket) => {
    through.push(request.url ?? '')
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
  })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  const address = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`
  for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'ALL_PROXY', 'all_proxy']) {
    vi.stubEnv(key, address)
  }
  vi.stubEnv('NO_PROXY', 'localhost,127.0.0.1,::1')
  vi.stubEnv('no_proxy', 'localhost,127.0.0.1,::1')
  await expect(latestAgy('https://google.test/a.json')).rejects.toThrow()
  expect(through).toEqual(['google.test:443'])
  await new Promise((resolve) => proxy.close(resolve))
  // Down: the proxy is what can't be reached, not the site, which nobody went looking for.
  const error: unknown = await latestAgy('https://google.test/a.json').catch((caught: unknown) => caught)
  expect(`${String(error)} ${String((error as Error).cause)}`).toContain('ECONNREFUSED')
})
