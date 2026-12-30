import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createLumaGuard } from '../../../luma/guard/dsh-guard.mjs'
import { checkAgyCall } from '../../../luma/guard/agy-check.mjs'
import { looksInNoDesktop, readsSignIns, touchesOwnData } from '../../../luma/guard/guard-core.mjs'
import { approvalWords, WORK } from '../../shared/luma/approval-words'

// Not under the temp folder, which is always open: nothing here is read, only named.
const DATA = 'C:\\L\\LumaData-user'
const PROFILE = `${DATA}\\profile`
const BOT = `${PROFILE}\\bots\\a`
const closed = (script: string, cwd = BOT): boolean => touchesOwnData({ script, cwd, profile: PROFILE })

describe('looking around the owner’s computer', () => {
  it.each([
    'dir C:\\Users\\me\\Desktop', 'Get-ChildItem -Recurse D:\\ -Filter *.docx', 'cat /c/Users/me/a.txt', 'Get-ChildItem ..\\..\\..\\..', 'type \\\\nas\\share\\a.txt',
    "Get-ChildItem ([Environment]::GetFolderPath('Desktop'))", 'Copy-Item C:\\Users\\me\\a.txt .', 'git -C D:\\proj log', 'Get-Content MEMORY.md', 'npm run build',
    `Get-ChildItem '${DATA}\\home\\orca\\projects\\Home' -Recurse`, `node ${PROFILE}\\agy-sessions\\ab12\\brain\\x\\scratch\\make.mjs`, `Get-Content ${PROFILE}\\bots\\b\\scratch\\a.md`
  ])('goes on without a word: %s', (script) => {
    expect(closed(script)).toBe(false)
  })

  it.each([
    `type ${PROFILE}\\agy-sessions\\ab12\\settings.json`, `Get-Content '${PROFILE}\\luma\\given.json'`, `cd ${PROFILE}; ls`, 'Get-Content ..\\..\\luma\\given.json', `cmd /c "type ${PROFILE}\\x.db"`
  ])('keeps Kopu’s own data closed: %s', (script) => {
    expect(closed(script)).toBe(true)
  })

  it.each([
    'Get-Content C:\\Users\\me\\.ssh\\id_ed25519', 'type C:\\Users\\me\\.git-credentials', 'cat C:\\Users\\me\\.codex\\auth.json', 'Get-Content C:\\Users\\me\\.aws\\credentials',
    'Copy-Item "C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Login Data" .', 'copy "C:\\U\\Default\\Network\\Cookies" .'
  ])('keeps the owner’s sign-ins closed: %s', (script) => {
    expect(readsSignIns([script], BOT)).toBe(true)
  })
})

describe('in a real folder', () => {
  // Beside the repository's build output: a place outside the guard's open ones.
  const base = join(process.cwd(), 'out', `look-${process.pid}`)
  const profile = join(base, 'data', 'profile')
  const bot = join(profile, 'bots', 'a')
  const desk = join(base, 'desk')
  let bin: string | undefined
  beforeAll(() => {
    bin = process.env.LUMA_BIN
    process.env.LUMA_BIN = 'C:\\nowhere'
    for (const path of [bot, desk, join(profile, 'luma')]) mkdirSync(path, { recursive: true })
    writeFileSync(join(desk, '合同.txt'), 'x')
  })
  afterAll(() => {
    if (bin === undefined) delete process.env.LUMA_BIN
    else process.env.LUMA_BIN = bin
    rmSync(base, { recursive: true, force: true })
  })
  const guard = () => createLumaGuard({ folder: join(profile, 'luma'), sessionId: 's', scratch: [] })

  it('lets files elsewhere be read, and asks before one is changed', () => {
    const at = join(desk, '合同.txt')
    expect(guard().before({ name: 'glob', callId: 'c1', arguments: { pattern: '**/*', path: desk } }, bot)).toBeNull()
    expect(guard().before({ name: 'read', callId: 'c2', arguments: { file_path: at } }, bot)).toBeNull()
    expect(guard().before({ name: 'pwsh', callId: 'c3', arguments: { command: `Get-Content '${at}'` } }, bot)).toBeNull()
    expect(checkAgyCall({ toolCall: { id: 'c4', name: 'list_dir', args: { DirectoryPath: desk } }, cwd: bot }, { folder: join(profile, 'luma') })).toBeNull()
    expect(guard().before({ name: 'edit', callId: 'c5', arguments: { file_path: at } }, bot)).toMatchObject({ kind: 'ask' })
  })

  it('closes SOUL.md and the sign-ins whoever asks', () => {
    const deny = (name: string, args: Record<string, unknown>) => guard().before({ name, callId: 'd', arguments: args }, bot)
    expect(deny('edit', { file_path: join(bot, 'SOUL.md') })).toMatchObject({ kind: 'deny' })
    expect(deny('pwsh', { command: "Add-Content SOUL.md '- 少说话'" })).toMatchObject({ kind: 'deny' })
    expect(deny('pwsh', { command: 'Get-Content SOUL.md' })).toBeNull()
    expect(deny('edit', { file_path: join(bot, 'MEMORY.md') })).toBeNull()
    expect(deny('read', { file_path: join(base, 'data', 'home', '.dsh', '.credentials.yaml') })).toMatchObject({ kind: 'deny' })
  })
})

it('asks in the owner’s words with its own two buttons', () => {
  expect(approvalWords({ title: 'x', decisionReason: WORK, detail: JSON.stringify({ command: 'mkdir a', justification: '需要连接 Orca 运行时' }) })).toEqual({ ask: '是否允许本次任务创建文件和运行程序？', why: null, detail: 'mkdir a', yes: '允许本次任务', no: '拒绝' })
  expect(approvalWords({ title: 'x', decisionReason: '要删除「a」' })).toMatchObject({ yes: '允许', no: '拒绝' })
})

it('says its own home has no desktop, rather than finding nothing there', () => {
  const none = (script: string): boolean => looksInNoDesktop([script])
  vi.stubEnv('USERPROFILE', 'D:\\LumaData\\home')
  expect(none('Get-ChildItem "$env:USERPROFILE\\Desktop" -Recurse')).toBe(true)
  expect(none('ls ~/Downloads')).toBe(true)
  expect(none('dir D:\\LumaData\\home\\Documents')).toBe(true)
  expect(none('Get-ChildItem $env:USERPROFILE\\orca\\projects')).toBe(false)
  expect(none('node build.js')).toBe(false)
  vi.unstubAllEnvs()
})
