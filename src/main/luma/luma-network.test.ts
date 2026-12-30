// The owner's own copy only ever goes through its fixed proxy; the package for others goes the way its user chose.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { setDefaultProxySessionResolver } from '../network/electron-default-proxy-session'
import { lumaAgentProxy } from './luma-agent-proxy'
import { network, validNetwork } from './luma-network'

const source = resolve(__dirname, '../../../luma')
const { bootText, guardText } = createRequire(__filename)(join(source, 'distribution/stage.cjs')) as { bootText: () => string; guardText: () => string }
const FIXED = 'http://127.0.0.1:10809'
const base = mkdtempSync(join(tmpdir(), 'luma net 网-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))
afterEach(() => vi.unstubAllEnvs())

/** Electron as far as a boot file reaches: writes down which way the program would go online. */
const ELECTRON = `
const Module = require('module'), load = Module._load
const said = { switches: {}, proxies: [], setup: false }
const session = { setProxy: (to) => { said.proxies.push(to); return Promise.resolve() } }
const app = {
  commandLine: { getSwitchValue: () => process.env.ORCA_USER_DATA_PATH, appendSwitch: (name, value = '') => { said.switches[name] = value } },
  on: (name, hear) => { if (name === 'session-created') { hear(session); void session.setProxy({ mode: 'direct' }) } },
  setProxy: session.setProxy, whenReady: () => ({ then: () => ({ catch() {} }) }), exit: (code) => process.exit(code),
  getVersion: () => '0.1.0-test4', setName() {}, setPath() {}, getPath: () => '', setAppLogsPath() {}, requestSingleInstanceLock: () => true
}
globalThis.said = said
Module._load = (name, ...rest) => name === 'electron' ? { app, shell: { openExternal() {}, openPath() {} } } : load(name, ...rest)
`
type Said = { switches: Record<string, string>; proxies: { mode: string; proxyRules?: string }[]; guarded: boolean }
let mock = ''
beforeAll(() => {
  mock = join(base, 'electron.cjs')
  writeFileSync(mock, ELECTRON)
})
function boot(kind: 'user' | 'public', proxy: string, more: { env?: Record<string, string>; network?: string } = {}): { code: number | null; said: Said | null } {
  const at = mkdtempSync(join(base, 'run '))
  const bin = join(at, 'Luma')
  const root = join(at, kind === 'user' ? 'LumaData-user' : 'Data')
  mkdirSync(join(bin, 'app/out/main'), { recursive: true })
  mkdirSync(join(root, 'home'), { recursive: true })
  writeFileSync(join(bin, 'app/boot.cjs'), kind === 'user' ? readFileSync(join(source, 'boot.cjs')) : bootText())
  writeFileSync(join(bin, 'app/net-guard.cjs'), kind === 'user' ? readFileSync(join(source, 'net-guard.cjs')) : guardText())
  writeFileSync(join(bin, 'app/out/main/index.js'), "console.log('SAID' + JSON.stringify({ ...said, guarded: !!require('net').Socket.prototype[Symbol.for('luma.net-guard')] })); process.exit(0)")
  if (more.network !== undefined) {
    writeFileSync(join(root, 'network.txt'), more.network)
  }
  const run = spawnSync(process.execPath, ['-r', mock, join(bin, 'app/boot.cjs')], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      SystemRoot: process.env.SystemRoot ?? '', LUMA_MODE: kind, LUMA_ROOT: root, LUMA_BIN: bin, ORCA_USER_DATA_PATH: join(root, 'profile'), USERPROFILE: join(root, 'home'), HOME: join(root, 'home'),
      AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', ORCA_BACKGROUND_LAUNCH: '1',
      ...(proxy ? { LUMA_PROXY: proxy, HTTP_PROXY: proxy, HTTPS_PROXY: proxy, ALL_PROXY: proxy, NO_PROXY: 'localhost' } : {}), ...more.env
    }
  })
  const line = run.stdout.split('\n').find((text) => text.startsWith('SAID'))
  return { code: run.status, said: line ? JSON.parse(line.slice(4)) : null }
}

describe('the owner’s own copy', () => {
  it('goes through its one proxy, and is held to it', () => {
    // Whatever a package for others would read lies there too.
    const { code, said } = boot('user', FIXED, { network: 'direct' })
    expect(code).toBe(0)
    expect(said!.guarded).toBe(true)
    expect(said!.switches['proxy-server']).toBe(FIXED)
    expect(said!.switches).not.toHaveProperty('no-proxy-server')
    expect(said!.proxies.length).toBeGreaterThan(0)
    expect(said!.proxies.every((to) => to.mode === 'fixed_servers' && to.proxyRules === FIXED)).toBe(true)
  })

  it.each(['', 'direct', 'http://192.168.1.2:10809', 'http://proxy.example:80'])('does not start at all on %j', (proxy) => {
    expect(boot('user', proxy, { network: 'direct' })).toEqual({ code: 78, said: null })
  })

  it('has no way to be changed from inside', async () => {
    const root = mkdtempSync(join(base, 'own '))
    for (const mode of ['user', 'test', 'parallel', '']) {
      vi.stubEnv('LUMA_MODE', mode)
      await expect(network(root, 'direct')).rejects.toThrow('不支持更改代理')
      await expect(network(root, 'system')).rejects.toThrow('不支持更改代理')
      expect(await network(root)).toEqual({ available: false, value: '' })
    }
    expect(existsSync(join(root, 'network.txt'))).toBe(false)
  })

  it('is packed with the address it always had', () => {
    expect(JSON.parse(readFileSync(join(source, 'proxy.json'), 'utf8')).url).toBe(FIXED)
    const launch = readFileSync(join(source, 'launch.ps1'), 'utf8')
    expect(launch).toContain("if($proxyUrl -notmatch '^http://127\\.0\\.0\\.1:\\d{2,5}$'){throw")
    expect(launch).toContain('LUMA_PROXY=$proxyUrl; HTTP_PROXY=$proxyUrl; HTTPS_PROXY=$proxyUrl; ALL_PROXY=$proxyUrl')
    expect(launch).not.toMatch(/network\.txt|lumakoRestart|direct/)
  })
})

describe('the package for others', () => {
  it.each([undefined, 'direct', 'system'])('leaves Chromium alone without an address: %s', (network) => {
    const { code, said } = boot('public', '', network === undefined ? {} : { network })
    expect(code).toBe(0)
    expect(said!.switches).not.toHaveProperty('no-proxy-server')
    expect(said!.switches).not.toHaveProperty('proxy-server')
    expect(said!.proxies).toEqual([])
    expect(said!.guarded).toBe(false)
  })

  it('is held to the proxy its user gave', () => {
    const proxy = 'http://proxy.example:7890'
    const { said } = boot('public', proxy, { network: proxy })
    expect(said!.guarded).toBe(true)
    expect(said!.switches['proxy-server']).toBe(proxy)
    expect(said!.proxies.every((to) => to.proxyRules === proxy)).toBe(true)
  })

  it('never goes round a proxy its user gave: not one that can not be read, nor when started without it', () => {
    for (const broken of ['http://proxy.example', 'http://proxy.example:0', 'http://proxy.example:99999', 'socks5://x:1', '']) {
      expect(boot('public', 'http://127.0.0.1:1', { network: broken }).said!.switches['proxy-server']).toBe('http://127.0.0.1:1')
      expect(boot('public', '', { network: broken }).code).toBe(78)
    }
    expect(boot('public', '', { network: 'http://proxy.example:7890' }).code).toBe(78)
    expect(boot('public', 'http://proxy.example:7890').code).toBe(78)
  })

  it('names neither the owner’s proxy nor their folders', () => {
    expect(bootText() + guardText()).not.toMatch(/10809|v2rayN|LumaData/)
  })

  it('refreshes child routes on launch and never replaces a failed lookup with direct access', async () => {
    let route = 'DIRECT'
    setDefaultProxySessionResolver(() => ({
      setProxy: async () => {},
      resolveProxy: async (url) => {
        if (!route) throw Error('unavailable')
        if (route.startsWith('PROXY') && url.startsWith('http://') && !url.includes('auth.openai.com')) return 'PROXY 127.0.0.1:7891'
        return url.includes('auth.openai.com') ? 'DIRECT' : route
      }
    }))
    try {
      vi.stubEnv('LUMA_MODE', 'public')
      vi.stubEnv('LUMA_PROXY', '')
      expect(await lumaAgentProxy('dsh')).toEqual({})
      route = 'PROXY 127.0.0.1:7890; DIRECT'
      for (const agent of ['codex', 'antigravity', 'dsh', 'claude']) {
        const env = await lumaAgentProxy(agent)
        expect(env.HTTPS_PROXY).toBe('http://127.0.0.1:7890')
        expect(env.HTTP_PROXY).toBe('http://127.0.0.1:7891')
        if (agent === 'codex') expect(env.NO_PROXY).toContain('auth.openai.com')
        if (agent === 'dsh') expect(env.NODE_USE_ENV_PROXY).toBe('1')
      }
      route = 'SOCKS5 127.0.0.1:1080'
      expect((await lumaAgentProxy('antigravity')).HTTPS_PROXY).toBe('socks5://127.0.0.1:1080')
      await expect(lumaAgentProxy('dsh')).rejects.toThrow('HTTP')
      await expect(lumaAgentProxy('claude')).rejects.toThrow('HTTP')
      route = 'DIRECT'
      expect(await lumaAgentProxy('codex')).toEqual({})
      route = ''
      await expect(lumaAgentProxy('codex')).rejects.toThrow('系统代理')
      vi.stubEnv('LUMA_MODE', 'user')
      expect(await lumaAgentProxy('codex')).toEqual({})
    } finally {
      setDefaultProxySessionResolver(null)
    }
  })

  it('takes system or a plain address, kept for the next start', async () => {
    const root = mkdtempSync(join(base, 'pub '))
    vi.stubEnv('LUMA_MODE', 'public')
    expect(await network(root)).toEqual({ available: true, value: 'system' })
    writeFileSync(join(root, 'network.txt'), 'direct')
    expect((await network(root)).value).toBe('system')
    vi.useFakeTimers()
    const restart = vi.fn()
    vi.stubGlobal('lumakoRestart', restart)
    expect((await network(root, 'http://127.0.0.1:7890')).value).toBe('http://127.0.0.1:7890')
    expect(readFileSync(join(root, 'network.txt'), 'utf8')).toBe('http://127.0.0.1:7890')
    vi.advanceTimersByTime(1_000)
    expect(restart).toHaveBeenCalledOnce()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    for (const bad of ['', 'socks5://127.0.0.1:1', 'http://a:b@c.d:80', 'http://c.d', 'http://c.d:0', 'http://c.d:99999', 'http://c.d:80/x', 'http://c.d:80\nx']) {
      expect(validNetwork(bad)).toBe(false)
      await expect(network(root, bad)).rejects.toThrow('主机:端口')
    }
  })
})
