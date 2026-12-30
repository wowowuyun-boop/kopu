import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkAgyCall, settleAgyCalls } from '../../../luma/guard/agy-check.mjs'
import { fetches, madeBook } from '../../../luma/guard/made.mjs'
import { createLumaGuard } from '../../../luma/guard/dsh-guard.mjs'

let root = ''
let work = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'luma-made-'))
  work = join(root, 'work')
  mkdirSync(work)
  vi.stubEnv('USERPROFILE', join(root, 'home'))
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})
const { madeBy, runsOnlyMade, ownersEnvironment, lineOf } = await import('./luma-open-made')
const chats = Promise.resolve({ s1: 'b1', helper: 'b1', s2: 'b2' })
const can = async (bot: string, path: string) => runsOnlyMade(path, await madeBy(bot, join(root, 'luma'), chats))
const at = (name: string) => join(work, name)

it('opens only what this Bot or its helper made, as it was left, with parts of its own', async () => {
  const guard = createLumaGuard({ folder: join(root, 'luma'), sessionId: 'helper' })
  const write = (name: string, text: string, callId: string) => {
    const call = { name: 'write', callId, arguments: { file_path: at(name) } }
    guard.before(call, work)
    writeFileSync(at(name), text)
    guard.after(call, work)
  }
  write('core.ps1', '"hi" # 双击 打开.bat', '1')
  write('打开.bat', 'start powershell -File "%~dp0core.ps1"', '2')
  expect(await can('b1', at('打开.bat'))).toBe(true)
  expect(await can('b2', at('打开.bat'))).toBe(false)
  // Someone changed what it runs.
  writeFileSync(at('core.ps1'), 'calc')
  expect(await can('b1', at('打开.bat'))).toBe(false)
  // It starts a program that was not made here.
  writeFileSync(at('setup.exe'), 'MZ')
  write('装.bat', 'start setup.exe', '3')
  expect(await can('b1', at('装.bat'))).toBe(false)
  // Changing a line in a file from elsewhere doesn't make it the Bot's.
  writeFileSync(at('别人的.bat'), 'del x')
  const edit = { name: 'edit', callId: '4', arguments: { file_path: at('别人的.bat') } }
  guard.before(edit, work)
  writeFileSync(at('别人的.bat'), 'echo x')
  guard.after(edit, work)
  expect(await can('b1', at('别人的.bat'))).toBe(false)
  // A write the owner refused leaves it someone else's.
  await new Promise((resolve) => setTimeout(resolve, 150))
  const refused = { name: 'write', callId: '5', arguments: { file_path: at('setup.exe'.replace('exe', 'bat')) } }
  writeFileSync(at('setup.bat'), 'theirs')
  await new Promise((resolve) => setTimeout(resolve, 150))
  guard.before(refused, work)
  guard.after(refused, work)
  expect(await can('b1', at('setup.bat'))).toBe(false)
  expect(guard.before({ name: 'write', arguments: { file_path: join(root, 'luma', 'made.jsonl') } }, work)).toMatchObject({ kind: 'deny' })
})

it('takes a program built from source, never one fetched, copied in or unpacked', async () => {
  const book = madeBook(join(root, 'luma'), 's1')
  const run = async (command: string, name: string, text: string) => {
    const from = Date.now() - 50
    writeFileSync(at(name), text)
    book.ran(command, work, from)
    await new Promise((resolve) => setTimeout(resolve, 120))
    return can('b1', at(name))
  }
  expect(await run('& $csc /target:winexe /out:a.exe a.cs', 'a.exe', 'built')).toBe(true)
  expect(await run('Copy-Item a.exe b.exe', 'b.exe', 'built')).toBe(true)
  expect(await run('Copy-Item C:\\x\\other.exe c.exe', 'c.exe', 'other')).toBe(false)
  expect(await run('Invoke-WebRequest https://a.com/d.exe -OutFile d.exe', 'd.exe', 'net')).toBe(false)
  expect(await run('curl -o e.exe a.com/e; csc a.cs', 'e.exe', 'net2')).toBe(false)
  expect(await run('Expand-Archive f.zip .', 'f.bat', 'zipped')).toBe(false)
  writeFileSync(at('get.ps1'), '(New-Object Net.WebClient).DownloadFile("https://a.com/g", "g.exe") # csc')
  expect(await run('.\\get.ps1', 'g.exe', 'net3')).toBe(false)
  expect(await run("Set-Content h.bat 'echo 1'", 'h.bat', 'echo 1')).toBe(true)
  expect(fetches('<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml">')).toBe(false)
  expect(fetches('start http://127.0.0.1:3000')).toBe(false)
})

it('starts it with the owner’s own settings and none of Luma’s', () => {
  const env = ownersEnvironment(
    { USERPROFILE: 'C:\\Users\\me', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', Path: '%SystemRoot%\\system32;%USERPROFILE%\\bin' },
    { SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Luma\\home', HTTP_PROXY: 'x', NODE_OPTIONS: 'y', ORCA_USER_DATA_PATH: 'z' }
  )
  expect(env).toEqual({ SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\me', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', Path: 'C:\\Windows\\system32;C:\\Users\\me\\bin' })
  expect(lineOf('C:\\a b\\打开.bat', 'C:\\Windows')).toBe('"start "" /d "C:\\a b" "C:\\Windows\\System32\\cmd.exe" /d /s /c ""C:\\a b\\打开.bat"""')
  expect(lineOf('C:\\a\\b.exe')).toBe('"start "" /d "C:\\a" "C:\\a\\b.exe""')
})

it('keeps the same book for Antigravity, whose check is a new program for every call', async () => {
  const owner = { folder: join(root, 'luma'), sessionId: 's1', scratch: [] }
  const call = (name: string, args: Record<string, unknown>) => checkAgyCall({ toolCall: { id: 'c', name, args }, cwd: work }, owner)
  expect(call('write_to_file', { TargetFile: at('t/开.bat') })).toBeNull()
  mkdirSync(at('t'))
  writeFileSync(at('t/开.bat'), 'echo 1')
  expect(call('run_command', { CommandLine: '& csc /out:t\\a.exe a.cs' })).toBeNull()
  writeFileSync(at('t/a.exe'), 'built')
  settleAgyCalls(owner)
  expect([await can('b1', at('t/开.bat')), await can('b1', at('t/a.exe')), await can('b2', at('t/a.exe'))]).toEqual([true, true, false])
  // Its own drafts go without asking; what was there does not.
  expect(call('run_command', { CommandLine: `Remove-Item -Recurse '${at('t')}'` })).toBeNull()
  writeFileSync(at('旧的.txt'), 'x')
  await new Promise((resolve) => setTimeout(resolve, 10))
  const old = createLumaGuard({ folder: join(root, 'luma'), sessionId: 'other', scratch: [] })
  expect(old.before({ name: 'pwsh', callId: 'z', arguments: { command: `Remove-Item '${at('旧的.txt')}'` } }, work)).toMatchObject({ kind: 'ask' })
})

it('is pressed only in the owner’s own window', async () => {
  const { LUMA_METHODS } = await import('../runtime/rpc/methods/luma')
  const open = LUMA_METHODS.find(({ name }) => name === 'luma.program.open')
  const ask = (caller: unknown) => (open as unknown as { handler: (params: unknown, context: unknown) => Promise<unknown> }).handler({ botId: 'b1', path: at('没有.bat') }, { caller })
  await expect(ask({ kind: 'local-cli' })).rejects.toThrow('只有主人')
  await expect(ask({ kind: 'paired-device', deviceId: 'x' })).rejects.toThrow('只有主人')
  await expect(ask(undefined)).rejects.toThrow('只有主人')
  await expect(ask({ kind: 'desktop' })).rejects.toThrow('未找到')
})
