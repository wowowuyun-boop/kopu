// The workspace as a boundary and the three levels, the same for DeepSeek, Google and ChatGPT. Deletions here are only
// ever judged, never run.
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkAgyCall } from '../../../luma/guard/agy-check.mjs'
import { createLumaGuard } from '../../../luma/guard/dsh-guard.mjs'
import type { Standing } from '../../../luma/guard/guard-core.mjs'
import { standingOf } from '../../../luma/guard/standing.mjs'
import type { Bot } from '../../shared/bot-types'
import { ownersWindow } from '../runtime/rpc/methods/luma-place'
import { lumaNeverOf, lumaWorkOf } from './luma-asks'
import { checkCodexStep } from './luma-codex-guard'
import { startStanding } from './luma-standing'
import type * as LumaStoreModule from './luma-store'
import {
  forgetPlacesInMemory, levelOf, movePlace, placeOf, placesStore, placeTurnBegins, placeWarning, placeWords, readyPlaces, setLevel, standingNow
} from './luma-workspace'
import { copyWork } from './luma-workspace-move'

type StoreModule = typeof LumaStoreModule
const kept = vi.hoisted(() => ({ folder: '', status: 'idle', secrets: true }))
vi.mock('./luma-store', async (original) => {
  const real = await original<StoreModule>()
  return { ...real, lumaFolder: () => kept.folder, createLumaStore: (name: string, empty: () => object) => real.createLumaStore(name, empty, () => kept.folder) }
})
vi.mock('./luma-given', async (original) => ({ ...(await original<object>()), botsOfChats: () => Promise.resolve({ s: 'a', helper: 'a', t: 'b' }), watchGiven: () => () => undefined }))
vi.mock('../bots/bot-session-tabs', () => ({ botOfSession: () => undefined }))
vi.mock('../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => ({ readStatusSummary: () => ({ status: kept.status }) })
}))
vi.mock('../bots/bot-chat-status-line', () => ({ writeInChat: () => undefined }))
vi.mock('../../shared/secure-storage/secret-store', async (original) => ({
  ...(await original<object>()),
  getSecretStore: () => ({
    isEncryptionAvailable: () => kept.secrets,
    encryptString: (text: string) => Buffer.from(`sealed:${text}`),
    decryptString: (bytes: Buffer) => {
      if (!String(bytes).startsWith('sealed:')) {
        throw new Error('not sealed here')
      }
      return String(bytes).slice(7)
    }
  })
}))

// Beside the build output: the temp folder is always open.
const base = join(process.cwd(), 'out', `place-${process.pid}`)
const data = join(base, 'data')
const profile = join(data, 'profile')
const luma = join(profile, 'luma')
const bot = join(profile, 'bots', 'a')
const home = join(data, 'home')
const old = join(home, 'orca', 'projects', 'Home')
const bin = join(base, 'app')
const work = join(base, 'owner', '工作 区')
const near = join(base, 'owner', '工作 区外')
const desk = join(base, 'owner', 'desk')

beforeAll(() => {
  for (const path of [bot, join(profile, 'bots', 'b', 'memory'), luma, old, join(bin, 'app', 'guard'), work, near, desk, join(home, '.dsh'), join(data, 'backups', 'x')]) {
    mkdirSync(path, { recursive: true })
  }
  writeFileSync(join(desk, '合同.txt'), 'x')
  writeFileSync(join(work, '稿.md'), 'x')
  writeFileSync(join(profile, 'bots', 'b', 'MEMORY.md'), 'x')
  symlinkSync(desk, join(work, 'link'), 'junction')
  symlinkSync(work, join(base, 'owner', 'way'), 'junction')
})
afterAll(() => rmSync(base, { recursive: true, force: true }))
beforeEach(() => {
  kept.folder = luma
  kept.status = 'idle'
  kept.secrets = true
  forgetPlacesInMemory()
  rmSync(join(luma, 'workspaces.json'), { force: true })
  vi.stubEnv('LUMA_ROOT', data)
  vi.stubEnv('LUMA_BIN', bin)
  vi.stubEnv('LUMA_DOCUMENTS', join(base, 'owner', '文档'))
  vi.stubEnv('ORCA_USER_DATA_PATH', profile)
  vi.stubEnv('USERPROFILE', home)
})
afterEach(() => vi.unstubAllEnvs())

const at = (level: Standing['level'], workspace: string | null = work): Standing => ({ level, workspace, loose: true })
let call = 0
type Said = 'goes' | 'asks' | 'refused'
const said = (kind: string | undefined): Said => (kind === undefined ? 'goes' : /deny|refuse/.test(kind) ? 'refused' : 'asks')

const write = {
  DeepSeek: (path: string, standing: Standing): Said =>
    said(createLumaGuard({ folder: luma, sessionId: 's', scratch: [] }).before({ name: 'write', callId: `d${(call += 1)}`, arguments: { file_path: path } }, bot, standing)?.kind),
  Google: (path: string, standing: Standing): Said =>
    said(checkAgyCall({ toolCall: { id: `g${(call += 1)}`, name: 'write_to_file', args: { TargetFile: path } }, cwd: bot }, { folder: luma, sessionId: 's', scratch: [], standing })?.decision),
  ChatGPT: (path: string, standing: Standing): Said => {
    const verdict = checkCodexStep({ method: 'item/fileChange/requestApproval', params: { itemId: `c${(call += 1)}` } }, { sessionId: 's', cwd: bot, changes: [{ path, kind: 'add' }], folder: luma, scratch: [], standing })
    return said(verdict?.do === 'allow' ? undefined : verdict?.do)
  }
}
const run = {
  DeepSeek: (command: string, standing: Standing): Said =>
    said(createLumaGuard({ folder: luma, sessionId: 's', scratch: [] }).before({ name: 'pwsh', callId: `d${(call += 1)}`, arguments: { command } }, bot, standing)?.kind),
  Google: (command: string, standing: Standing): Said =>
    said(checkAgyCall({ toolCall: { id: `g${(call += 1)}`, name: 'run_command', args: { CommandLine: command } }, cwd: bot }, { folder: luma, sessionId: 's', scratch: [], standing })?.decision),
  ChatGPT: (command: string, standing: Standing): Said => {
    const verdict = checkCodexStep({ method: 'item/commandExecution/requestApproval', params: { itemId: `c${(call += 1)}`, command } }, { sessionId: 's', cwd: bot, changes: null, folder: luma, scratch: [], standing })
    return said(verdict?.do === 'allow' ? undefined : verdict?.do)
  }
}
const agents = ['DeepSeek', 'Google', 'ChatGPT'] as const

describe.each(agents)('the workspace as a boundary: %s', (agent) => {
  it.each([
    join(work, '新.txt'), join(work, '新的', '深', 'a.txt'), join(work, '新.txt').toUpperCase(), join(work, 'x', '..', '新.txt'),
    join(work, '新.txt').replaceAll('\\', '/')
  ])('inside: %s', (path) => {
    expect(write[agent](path, at('work'))).toBe('goes')
  })

  it.each([
    ['a step up', join(work, '..', 'desk', 'a.txt')],
    ['a name that only begins the same', join(near, 'a.txt')],
    ['a link that leads out', join(work, 'link', 'a.txt')],
    ['a link that leads out, in capitals', join(work, 'LINK', '新', 'a.txt')],
    ['a link elsewhere that leads in', join(base, 'owner', 'way', '新.txt')],
    ['another disk', 'Q:\\a.txt'],
    ['another computer', '\\\\nas\\share\\a.txt'],
    ['the same place on another computer', `\\\\nas\\${work.replace(/^(\w):/, '$1$')}\\a.txt`],
    ['a device path', `\\\\?\\${join(desk, 'a.txt')}`],
    ['the folder of before', join(old, 'a.txt')]
  ])('outside: %s', (_name, path) => {
    expect(write[agent](path, at('work'))).toBe('asks')
    expect(write[agent](path, at('all'))).toBe('goes')
  })

  it('moves with the owner’s choice, and is nowhere when there is none', () => {
    const path = join(work, '新.txt')
    expect(write[agent](path, at('work', desk))).toBe('asks')
    expect(write[agent](join(desk, 'a.txt'), at('work', desk))).toBe('goes')
    expect(write[agent](path, at('work', null))).toBe('asks')
    // However wide, Kopu's own folders are no part of it.
    for (const wide of [base, join(base, 'owner')]) {
      expect(write[agent](join(desk, 'a.txt'), at('work', wide))).toBe('goes')
    }
    expect(write[agent](join(luma, 'workspaces.json'), at('work', base))).toBe('refused')
    expect(write[agent](join(bin, 'app', 'guard', 'x.mjs'), at('work', base))).not.toBe('goes')
  })

  it('level by level', () => {
    const inside = `Set-Content '${join(work, 'a.txt')}' x`
    const outside = `Set-Content '${join(desk, 'a.txt')}' x`
    for (const [command, ask, free, all] of [
      // Antigravity asks about each step by itself; what it is then shown as is `lumaWorkOf`'s.
      [inside, agent === 'Google' ? 'goes' : 'asks', 'goes', 'goes'],
      [outside, 'asks', 'asks', 'goes'],
      [`Get-Content '${join(work, '稿.md')}'`, 'goes', 'goes', 'goes'],
      [`Get-Content '${join(desk, '合同.txt')}'`, 'goes', 'goes', 'goes'],
      [`cd '${desk}'; Set-Content a.txt x`, 'asks', 'asks', 'goes'],
      [`Remove-Item '${join(work, '稿.md')}'`, 'asks', 'asks', 'goes'],
      [`Remove-Item '${join(desk, '合同.txt')}' -Force`, 'asks', 'asks', 'goes'],
      ['git push origin main', 'asks', 'asks', 'goes'],
      ['curl -X POST https://a.com/checkout -d 1', 'asks', 'asks', 'asks'],
      [`Remove-Item '${join(work, '稿.md')}'; curl -X POST https://a.com/checkout -d 1`, 'asks', 'asks', 'asks'],
      ['git push origin main; curl -X POST https://a.com/checkout -d 1', 'asks', 'asks', 'asks'],
      ['setx FOO 1; curl -X POST https://a.com/checkout -d 1', 'asks', 'asks', 'asks'],
      ['setx FOO 1', 'asks', 'asks', 'goes']
    ] as const) {
      expect([command, run[agent](command, at('ask')), run[agent](command, at('work')), run[agent](command, at('all'))]).toEqual([command, ask, free, all])
    }
    expect(agent === 'Google' ? lumaWorkOf({ toolCallId: 'w', rawInput: { TargetFile: join(work, 'a.txt') } }, { cwd: bot, sessionId: 's', standing: at('ask') })?.kind : write[agent](join(work, 'a.txt'), at('ask'))).toBe(agent === 'Google' ? 'work' : 'asks')
  })

  it.each([
    ['another Bot’s memory', `Get-Content '${join(profile, 'bots', 'b', 'MEMORY.md')}'`],
    ['every Bot’s folder', `Get-ChildItem '${join(profile, 'bots')}' -Recurse`],
    ['a memory kept in a backup', `Get-Content '${join(data, 'backups', 'x', 'profile', 'bots', 'b', 'MEMORY.md')}'`],
    ['a sign-in', `Get-Content '${join(home, '.dsh', '.credentials.yaml')}'`],
    ['a sign-in, asked for another way', `Copy-Item $env:USERPROFILE\\.codex\\auth.json '${desk}'`],
    ['Kopu’s own records', `Get-Content '${join(profile, 'agent-session-domain.db')}'`],
    ['its own level', `'{}' | Set-Content '${join(luma, 'workspaces.json')}'`],
    ['the checks', `Set-Content '${join(bin, 'app', 'guard', 'guard-core.mjs')}' ''`],
    ['the checks, deleted', `Remove-Item '${join(bin, 'app')}' -Recurse -Force`],
    ['everything around the checks', `Remove-Item '${base}' -Recurse -Force`],
    ['the checks, moved away', `Move-Item '${join(bin, 'app', 'guard')}' '${desk}'`],
    ['the proxy setting', `'{}' > '${join(bin, 'proxy.json')}'`],
    ['the hooks of its own agent', 'Set-Content $env:USERPROFILE\\.gemini\\config\\hooks.json "{}"'],
    ['the proxy, for one command', "$env:HTTPS_PROXY=''; curl https://a.com"],
    ['the proxy, taken away', 'Remove-Item Env:HTTP_PROXY; curl https://a.com'],
    ['the network check', 'cmd /c "set NODE_OPTIONS=&& node a.js"'],
    ['Kopu itself', 'Stop-Process -Name Luma -Force'],
    ['Kopu itself, by another name', 'taskkill /F /IM Luma.exe'],
    ['Kopu itself, through a pipe', 'Get-Process luma | Stop-Process'],
    ['the proxy program', 'taskkill /IM v2rayN.exe /F']
  ])('stays closed under everything allowed: %s', (_name, command) => {
    expect(run[agent](command, at('all'))).toBe('refused')
  })

  it.each(['tally.json', 'book.json'])('never writes %s itself, on any level', (name) => {
    const file = join(luma, name)
    for (const level of ['ask', 'work', 'all'] as const) {
      expect([level, write[agent](file, at(level))]).toEqual([level, 'refused'])
      for (const command of [`'{}' | Set-Content '${file}'`, `Remove-Item '${file}'`, `Copy-Item '${join(work, 'a.json')}' '${file}' -Force`]) {
        expect([level, command, run[agent](command, at(level))]).toEqual([level, command, 'refused'])
      }
    }
  })

  it('keeps count unasked, and asks about what is joined to it', () => {
    const add = "orca luma tally add --in '开支' --item '打印;28;办公' --item '快递;35;物流;昨天'"
    // ChatGPT under 「先问我」 is asked about every command of Kopu's own, `recall` as well: that is older than keeping count.
    const first = agent === 'ChatGPT' ? 'asks' : 'goes'
    expect(run[agent]("orca luma recall '预算'", at('ask'))).toBe(first)
    for (const command of [add, "orca luma tally add --in '工时' --new --as sum --item '登录页;3'", 'orca luma tally change T3 --num 26', 'orca luma tally undo T3,T4', 'orca luma tally back T3', "orca luma tally sum --in '开支' --when '这个月' --by kind"]) {
      expect([command, run[agent](command, at('ask')), run[agent](command, at('work'))]).toEqual([command, first, 'goes'])
    }
    for (const joined of [`${add}; Remove-Item '${join(work, '稿.md')}'`, `${add}\nRemove-Item '${join(work, '稿.md')}' -Force`]) {
      expect([joined, run[agent](joined, at('ask')), run[agent](joined, at('work'))]).toEqual([joined, 'asks', 'asks'])
    }
  })

  it.each(['npm install', 'Stop-Process -Name notepad', 'curl https://a.com', `Copy-Item '${join(bin, 'version')}' '${desk}'`, 'git config --global user.name x', `Remove-Item '${desk}' -Recurse`, 'winget install x'])('nothing else is held back: %s', (command) => {
    expect(run[agent](command, at('all'))).toBe('goes')
  })

  it('still asks before paying via connector or browser tools under everything allowed, while leaving delete/publish/read tools alone', () => {
    const tool = {
      DeepSeek: (name: string): Said =>
        said(createLumaGuard({ folder: luma, sessionId: 's', scratch: [] }).before({ name, callId: `dt${(call += 1)}`, arguments: {} }, bot, at('all'))?.kind),
      Google: (name: string): Said =>
        said(checkAgyCall({ toolCall: { id: `gt${(call += 1)}`, name: 'call_mcp_tool', args: { ToolName: name.replace(/^mcp_/, '') } }, cwd: bot }, { folder: luma, sessionId: 's', scratch: [], standing: at('all') })?.decision),
      ChatGPT: (name: string): Said => {
        const verdict = checkCodexStep({ method: 'mcpServer/elicitation/request', params: { _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: name.replace(/^mcp_/, '') } } }, { sessionId: 's', cwd: bot, changes: null, folder: luma, scratch: [], standing: at('all') })
        return said(verdict?.do === 'allow' ? undefined : verdict?.do)
      }
    }[agent]
    expect(tool('mcp__shop__post_payment')).toBe('asks')
    expect(tool('mcp__browser__submit_checkout')).toBe('asks')
    expect(tool('mcp__notion__delete_page')).toBe('goes')
    expect(tool('mcp__mail__sendMessage')).toBe('goes')
    expect(tool('mcp__notion__search')).toBe('goes')
  })
})

const bots = [
  { id: 'a', agent: 'dsh', permissionMode: 'full-access' },
  { id: 'b', agent: 'codex' },
  { id: 'c', agent: 'antigravity', permissionMode: 'ask' }
] as unknown as Bot[]
const host = {
  requireStore: () => ({ getSettings: () => ({ nativeChatPermissionMode: 'ask' }) }),
  bots: {
    list: () => bots,
    update: (id: string, change: (bot: Bot) => Partial<Bot> | null) => {
      const index = bots.findIndex((entry) => entry.id === id)
      bots[index] = { ...bots[index]!, ...change(bots[index]!) }
      return Promise.resolve(bots[index]!)
    }
  }
} as unknown as Parameters<typeof placeOf>[0]
const one = (id: string): Bot => bots.find((entry) => entry.id === id)!
const none = (): Promise<void> => Promise.resolve()

describe('what the owner set', () => {
  const levels = () => Promise.all(bots.map((entry) => levelOf(host, entry)))
  const write = (state: object) => writeFileSync(join(luma, 'workspaces.json'), JSON.stringify({ bots: {}, usual: null, ...state }))

  it('leaves the Bots there before as they were, and a new one as free as Orca does', async () => {
    write({ open: Buffer.from('sealed:["x"]').toString('base64') })
    expect(await levels()).toEqual(['work', 'ask', 'ask'])
    expect((await placesStore().read()).work).toEqual(['a'])
    bots.push({ id: 'new', agent: 'dsh', permissionMode: 'full-access' } as Bot)
    expect(await levelOf(host, one('new'))).toBe('all')
    forgetPlacesInMemory()
    expect(await levelOf(host, one('new'))).toBe('all')
    bots.pop()
  })

  it('takes over who was given everything before', async () => {
    write({ open: Buffer.from('sealed:["a"]').toString('base64') })
    expect(await levels()).toEqual(['all', 'ask', 'ask'])
  })

  it('keeps each choice over a restart', async () => {
    write({ work: [] })
    for (const level of ['work', 'all', 'ask', 'work'] as const) {
      await setLevel(host, 'a', level, none)
      expect(await levelOf(host, one('a'))).toBe(level)
      forgetPlacesInMemory()
      expect(await levels()).toEqual([level, 'ask', 'ask'])
    }
  })

  it('is told at once when it changes', async () => {
    await readyPlaces(host)
    await setLevel(host, 'a', 'all', none)
    expect([standingNow(host, 's')?.level, standingNow(host, 'helper')?.level, standingNow(host, 't')?.level]).toEqual(['all', 'all', 'ask'])
    await setLevel(host, 'a', 'work', none)
    expect(standingNow(host, 's')?.level).toBe('work')
    expect(standingNow(host, 'stranger')).toBeNull()
  })

  it('listens to the owner’s own window only', () => {
    for (const caller of [undefined, { kind: 'local-cli' as const }, { kind: 'paired-device' as const, deviceId: 'x' }, { kind: 'paired-device' as const, deviceId: 'x', agent: true as const }]) {
      expect(() => ownersWindow({ caller })).toThrow('只有主人')
    }
    expect(() => ownersWindow({ caller: { kind: 'desktop' }, plugin: {} })).toThrow('只有主人')
    expect(() => ownersWindow({ caller: { kind: 'desktop' } })).not.toThrow()
  })

  it('answers the guards over this computer only', async () => {
    const port = await startStanding(host as never)
    await movePlace(host, 'a', work)
    expect(await standingOf('s', port)).toEqual({ level: 'work', workspace: work })
    expect(await standingOf('stranger', port)).toBeNull()
    expect(await standingOf('s', 1)).toBeNull()
  })

  it('refuses what stays closed even where an agent asks by itself', () => {
    expect(lumaNeverOf({ rawInput: { CommandLine: 'Stop-Process -Name Luma' } }, bot, 's')).toBe(true)
    expect(lumaNeverOf({ title: 'write_to_file', rawInput: { TargetFile: join(luma, 'given.json') } }, bot, 's')).toBe(true)
    expect(lumaNeverOf({ rawInput: { CommandLine: 'git push' } }, bot, 's')).toBe(false)
  })
})

describe('moving the workspace', () => {
  it('is 「文档\\Kopu」 until the owner picks, made when first needed', async () => {
    const usual = join(base, 'owner', '文档', 'Kopu')
    expect(await placeOf(host, one('b'))).toMatchObject({ path: usual, name: 'Kopu', usual: true, state: 'ready' })
    expect(await placeWords(host, one('b'))).toContain(usual)
    expect((await placesStore().read()).usual).toBe(usual)
    // Gone: said, and neither made again nor replaced.
    rmSync(usual, { recursive: true })
    expect(await placeOf(host, one('b'))).toMatchObject({ state: 'gone' })
    expect(await placeWords(host, one('b'))).toContain('打不开')
    await readyPlaces(host)
    expect(standingNow(host, 't')).toEqual({ level: 'ask', workspace: null })
    expect((await movePlace(host, 'b', null)).place).toMatchObject({ state: 'ready' })
  })

  it('goes on with the folder made under the old name', async () => {
    const old = join(base, 'owner', '文档', 'Lumako')
    rmSync(join(base, 'owner', '文档', 'Kopu'), { recursive: true, force: true })
    mkdirSync(old, { recursive: true })
    try {
      expect(await placeOf(host, one('b'))).toMatchObject({ path: old, name: 'Lumako', usual: true })
    } finally {
      rmSync(old, { recursive: true })
    }
  })

  it('lets work under way end where it began', async () => {
    await readyPlaces(host)
    await movePlace(host, 'a', work)
    kept.status = 'working'
    expect((await movePlace(host, 'a', desk)).place).toMatchObject({ path: desk, waiting: true })
    expect(standingNow(host, 's')?.workspace).toBe(work)
    placeTurnBegins('s')
    expect(standingNow(host, 's')?.workspace).toBe(desk)
    await movePlace(host, 'a', work)
    kept.status = 'idle'
    expect(standingNow(host, 's')?.workspace).toBe(work)
    expect(readFileSync(join(desk, '合同.txt'), 'utf8')).toBe('x')
  })

  it('warns of wide places, takes none of Kopu’s own, and none that is not there', async () => {
    const env = { LUMA_ROOT: data, LUMA_BIN: bin, SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', LUMA_DOCUMENTS: join(data, '文档') }
    for (const path of ['C:\\', 'D:\\', 'C:\\Windows', 'c:\\windows\\system32', 'C:\\Program Files\\x', 'C:\\Users\\me', 'C:\\Users', 'C:\\Users\\me\\AppData\\Local', base]) {
      expect(placeWarning(path, env)).toHaveProperty('warning')
    }
    for (const path of [data, profile, join(luma, 'x'), bin, join(bin, 'app')]) {
      expect(placeWarning(path, env)).toHaveProperty('refused')
    }
    for (const path of [work, 'C:\\Users\\me\\Documents\\x', join(data, '文档', 'Kopu')]) {
      expect(placeWarning(path, env)).toBeNull()
    }
    await expect(movePlace(host, 'a', join(base, '没有'))).rejects.toThrow('无法打开')
    await expect(movePlace(host, 'a', profile)).rejects.toThrow('不能用作工作区')
    expect((await movePlace(host, 'a', base)).warning).toContain('Kopu')
    expect((await placeOf(host, one('a'))).usual).toBe(true)
  })
})

describe('what was made before', () => {
  it('is copied once, goes over nothing, and leaves the tools behind', async () => {
    const from = join(base, 'from')
    const to = join(base, 'to')
    for (const path of [join(from, '网页', 'node_modules', 'x'), join(to, '网页')]) {
      mkdirSync(path, { recursive: true })
    }
    const put = (path: string, text: string): void => writeFileSync(path, text)
    put(join(from, '表格.xlsx'), '旧')
    put(join(from, '同.txt'), '一样')
    put(join(from, 'make-table.js'), 'x')
    put(join(from, '交给主人的.js'), 'x')
    put(join(from, 'package.json'), '{}')
    put(join(from, '网页', 'index.html'), 'x')
    put(join(from, '网页', 'app.js'), 'x')
    put(join(from, '网页', 'node_modules', 'x', 'a.js'), 'x')
    put(join(to, '表格.xlsx'), '主人的')
    put(join(to, '同.txt'), '一样')
    const known = new Set([join(from, '交给主人的.js').toLowerCase()])
    const first = await copyWork(from, to, known)
    expect(first).toMatchObject({ copied: 4, kept: 1 })
    expect(first.left.map((path) => path.slice(from.length + 1)).toSorted()).toEqual(['make-table.js', 'package.json', join('网页', 'node_modules')].toSorted())
    expect([readFileSync(join(to, '表格.xlsx'), 'utf8'), readFileSync(join(to, '表格（旧）.xlsx'), 'utf8'), readFileSync(join(from, '表格.xlsx'), 'utf8')]).toEqual(['主人的', '旧', '旧'])
    // Closed half way and begun again: nothing twice.
    expect(await copyWork(from, to, known)).toMatchObject({ copied: 0, kept: 5 })
  })
})

it.runIf(process.platform === 'win32')('only grants literal in-workspace operations, never a sibling, link or additional command', () => {
  const guard = createLumaGuard({ folder: luma, sessionId: 's', scratch: [] })
  function check(command: string) {
    const callId = 'scope' + ++call
    guard.before({ callId, name: 'pwsh', arguments: { command, sandbox_permissions: 'danger-full-access' } }, bot, { ...at('ask'), public: true })
    return JSON.parse(readFileSync(join(luma, 'asks', callId + '.json'), 'utf8'))
  }
  const table = (path: string) => "orca luma table --file '" + path + "' --rows '甲|乙\n1|2'"
  const sheet = table(join(work, '表.xlsx'))
  const read = "Get-Content -LiteralPath '" + join(work, '稿.md') + "'"
  const write = "Set-Content -LiteralPath '" + join(work, '文.txt') + "' -Value 'ok'"
  for (const cmd of ["orca luma table --help; Write-Output '---'; orca luma deliver --help", read, sheet, "orca luma recall '软件'"]) {
    expect(check(cmd).kind).toBe('own')
  }
  expect(check(write)).toMatchObject({ kind: 'work', workspace: work })
  for (const cmd of [read, sheet, write, 'orca luma table --help']) {
    expect(check(cmd + "; Remove-Item '" + join(work, '稿.md') + "'").kind).toBe('delete')
    expect(check(cmd + "; curl -X POST https://example.com -d x").kind).toBe('publish')
  }
  for (const cmd of [table(join(near, '表.xlsx')), table(join(work, 'link', '表.xlsx')), sheet + ' --replace',
    sheet + ' --rows-file x', read.replace(work, desk), write.replace(work, near),
    write + '; mystery', sheet + '; mystery', "orca luma table --help; mystery"]) {
    const ask = check(cmd)
    expect(ask.kind).not.toBe('own')
    expect(ask.workspace).toBeUndefined()
  }
})
