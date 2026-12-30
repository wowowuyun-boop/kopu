import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkAgyCall } from '../../../luma/guard/agy-check.mjs'
import { installAgyGuard } from './luma-agy-guard'
import { lumaAskFor, lumaAskOfCommand } from './luma-asks'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'luma agy '))
  vi.stubEnv('LUMA_ROOT', root)
  vi.stubEnv('LUMA_BIN', join(root, 'bin'))
  vi.stubEnv('ORCA_USER_DATA_PATH', root)
  await mkdir(join(root, 'work'))
  await writeFile(join(root, 'work', 'a.txt'), 'old')
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
})
const folder = (): string => join(root, 'luma')
const work = (): string => join(root, 'work')
const check = (name: string, args: Record<string, unknown>, id = 'c1') =>
  checkAgyCall({ toolCall: { id, name, args }, cwd: work() }, { folder: folder(), scratch: [] })
const copies = async (): Promise<string[]> => readdir(join(folder(), 'undo', 'blobs')).catch(() => [])

it('keeps a copy and asks before a delete, and tells Luma why', async () => {
  expect(check('run_command', { CommandLine: 'Remove-Item a.txt' })).toMatchObject({ decision: 'force_ask' })
  expect(await copies()).toHaveLength(1)
  expect(lumaAskFor('c1', folder())).toMatchObject({ kind: 'delete', detail: 'Remove-Item a.txt' })
})

it('asks before publishing, and before a delete tool of any name', () => {
  expect(check('run_command', { CommandLine: 'git push origin main', Cwd: work() })).not.toBeNull()
  expect(check('delete_directory', { DirectoryPath: 'x' })).not.toBeNull()
  expect(check('mcp_tool', { ToolName: 'send_message' })).not.toBeNull()
})

it('leaves other calls to Antigravity, with a copy of what they change', async () => {
  expect(check('run_command', { CommandLine: 'Get-ChildItem' })).toBeNull()
  expect(await copies()).toHaveLength(0)
  expect(check('edit_file', { Path: join(work(), 'a.txt'), Edits: [] })).toBeNull()
  expect(await copies()).toHaveLength(1)
})

it('runs as Antigravity runs it, and asks when it can not tell', () => {
  const script = resolve('luma/guard/agy-guard.mjs')
  const run = (input: string): string =>
    spawnSync(process.execPath, [script, folder()], { input, encoding: 'utf8' }).stdout
  expect(JSON.parse(run(JSON.stringify({ toolCall: { id: 'c2', name: 'run_command', args: { CommandLine: 'git push' } }, cwd: work() })))).toMatchObject({ decision: 'force_ask' })
  expect(run(JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'dir' } }, cwd: work() }))).toBe('')
  expect(JSON.parse(run('not json'))).toMatchObject({ decision: 'force_ask' })
})

it('checks the command itself when the hook left nothing', () => {
  const call = (command: string) => lumaAskOfCommand({ toolCallId: 'c3', rawInput: { CommandLine: command } }, work(), folder())
  expect(call('dir')).toBeNull()
  expect(call('git push')).toMatchObject({ kind: 'publish' })
  expect(lumaAskFor('c3', folder())).toMatchObject({ kind: 'publish' })
})

it('adds itself beside what the hooks file already has, once', async () => {
  const path = join(root, 'hooks.json')
  await writeFile(path, JSON.stringify({ mine: { Stop: [] } }))
  await installAgyGuard(path)
  const first = await readFile(path, 'utf8')
  expect(Object.keys(JSON.parse(first))).toEqual(['mine', 'luma-guard'])
  await installAgyGuard(path)
  expect(await readFile(path, 'utf8')).toBe(first)
})
