import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { checkAgyCall } from '../../../luma/guard/agy-check.mjs'

// Neither in the system's temp folder nor beside the guard's own program, which are open to every Bot anyway.
const root = mkdtempSync(resolve('..', '.agy-tools-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const profile = join(root, 'profile')
const folder = join(profile, 'luma')
const cwd = join(profile, 'bots', 'b1')
const session = join(profile, 'agy-sessions', 'abc')
const tools = join(session, 'mcp', 'composio_x')
for (const dir of [folder, cwd, tools]) mkdirSync(dir, { recursive: true })
const file = join(tools, 'COMPOSIO_MULTI_EXECUTE_TOOL.json')
for (const made of [file, join(session, 'settings.json'), join(session, 'antigravity-oauth-token')]) writeFileSync(made, '{}')
let id = 0
const check = (name: string, args: Record<string, string>) =>
  checkAgyCall(
    { toolCall: { id: `c${id++}`, name, args }, cwd } as never,
    { folder, sessionId: 's', scratch: [], standing: { level: 'work', workspace: cwd } } as never
  )

it('lets Antigravity read what an app’s tools take, which it does before it uses one', () => {
  expect(check('view_file', { AbsolutePath: file })).toBeNull()
  expect(check('list_dir', { DirectoryPath: tools })).toBeNull()
  expect(check('run_command', { CommandLine: `Get-Content "${file}"`, Cwd: cwd })).toBeNull()
})
it('opens nothing else beside them, and lets none of them be changed unasked', () => {
  expect(check('view_file', { AbsolutePath: join(session, 'settings.json') })).toMatchObject({ decision: 'deny' })
  expect(check('view_file', { AbsolutePath: join(session, 'antigravity-oauth-token') })).toMatchObject({ decision: 'deny' })
  expect(check('write_to_file', { TargetFile: file, CodeContent: 'x' })).not.toBeNull()
})
