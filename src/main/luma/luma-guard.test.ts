import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { riskOfCommand, riskOfTool } from '../../../luma/guard/guard-core.mjs'
import { createLumaGuard } from '../../../luma/guard/dsh-guard.mjs'
import { restoreRows, savedRows } from './luma-undo'

let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'luma-guard-'))
  mkdirSync(join(root, 'work'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const kind = (script: string) => riskOfCommand(script, { cwd: 'C:\\work', scratch: ['C:\\scratch'] })?.kind ?? null

describe('what waits for the owner', () => {
  it.each([
    ['Remove-Item .\\a.txt', 'delete'],
    ['Get-ChildItem *.tmp | Remove-Item -Force', 'delete'],
    ['cd x; rm -rf build', 'delete'],
    ['cmd /c "echo 1" && del a.txt', 'delete'],
    ['git reset --hard HEAD~1', 'delete'],
    ['python -c "import shutil; shutil.rmtree(\'x\')"', 'delete'],
    ["node -e \"require('fs').unlinkSync('a')\"", 'delete'],
    ['[IO.File]::Delete("C:\\a")', 'delete'],
    ['git push origin main', 'publish'],
    ['& "C:\\Program Files\\Git\\cmd\\git.exe" push', 'publish'],
    ['gh pr create --title x', 'publish'],
    ['npm publish', 'publish'],
    ["curl -X POST https://a.com -d '1'", 'publish'],
    ['Invoke-RestMethod https://a.com -Method Post -Body $b', 'publish'],
    ['orca slack post --to x', 'publish'],
    ["curl -d 'x=1' https://shop.com/checkout", 'pay'],
    ["Remove-Item .\\a.txt; curl -d 'x=1' https://shop.com/checkout", 'pay'],
    ["git push origin main; curl -X POST https://shop.com/payment -d '1'", 'pay'],
    ['python -c "import os, requests; os.remove(\'a.txt\'); requests.post(\'https://shop.com/checkout\', data={\'x\':1})"', 'pay'],
    ["icacls 'C:\\\\a' /grant '*S-1-5-21:(OI)(CI)M' | Out-String", 'system'],
    ['Set-Acl a $acl', 'system'],
    ['Set-ExecutionPolicy Bypass -Force', 'system'],
    ['Set-ItemProperty HKCU:\\Software\\x -Name a -Value 1', 'system'],
    ['Start-Process pwsh -Verb RunAs', 'system'],
    ['schtasks /create /tn x /tr y', 'system'],
  ])('%s → %s', (script, expected) => expect(kind(script)).toBe(expected))

  it.each([
    'Get-Content a.txt',
    'icacls C:\\a',
    'Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force',
    'Get-Acl a',
    'Set-ItemProperty a.txt -Name IsReadOnly -Value $false',
    'reg query HKCU\\x',
    'schtasks /query',
    'git status; git diff; git commit -m "remove old rows"',
    'curl https://a.com/file.json -o x.json',
    "curl -X POST http://127.0.0.1:3000/api -d '1'",
    'Remove-Item C:\\scratch\\draft\\a.txt -Force',
    'gh pr view 3',
    'echo "rm -rf is dangerous"',
    "orca luma note rm N3",
    "orca luma deliver --rev 1 --summary 'delete from list'"
  ])('%s runs', (script) => expect(kind(script)).toBeNull())

  it('asks before a connected service deletes, sends or pays (pay beats publish/delete in mixed names)', () => {
    expect(riskOfTool('mcp__notion__delete_page')?.kind).toBe('delete')
    expect(riskOfTool('mcp__mail__sendMessage')?.kind).toBe('publish')
    expect(riskOfTool('mcp__stripe__post_payment')?.kind).toBe('pay')
    expect(riskOfTool('mcp__browser__checkout')?.kind).toBe('pay')
    expect(riskOfTool('mcp__notion__search')).toBeNull()
    expect(riskOfTool('write')).toBeNull()
  })
})

describe('a Bot tidying up after itself', () => {
  const ps = (command: string, callId = 'c') => ({ name: 'pwsh', callId, arguments: { command } })

  it('clears away what it just made without asking, and asks by name for what was there', async () => {
    const work = join(root, 'work')
    writeFileSync(join(work, '合同.docx'), '主人的')
    await new Promise((resolve) => setTimeout(resolve, 150))
    const guard = createLumaGuard({ folder: join(root, 'luma'), sessionId: 's1', scratch: [] })
    const draft = { name: 'write', arguments: { file_path: join(work, '_t1.ps1') } }
    guard.before(draft, work)
    writeFileSync(join(work, '_t1.ps1'), 'x')
    guard.after(draft, work)
    const run = ps('& .\\_t1.ps1', 'r')
    guard.running(run)
    writeFileSync(join(work, '_test_history.json'), '[]')
    guard.after(run, work)
    const inside = { name: 'write', arguments: { file_path: join(work, 'tests', 'a.ps1') } }
    guard.before(inside, work)
    mkdirSync(join(work, 'tests'))
    writeFileSync(join(work, 'tests', 'a.ps1'), 'x')
    guard.after(inside, work)
    expect(guard.before(ps(`$p='${join(work, 'tests')}'; if(Test-Path -LiteralPath $p){ Remove-Item -LiteralPath $p -Recurse -Force }`), work)).toBeNull()
    expect(guard.before(ps(`$d=Join-Path '${work}' '还没有'; mkdir $d; Remove-Item -LiteralPath (Join-Path $d '.write-test') -Force`), work)).toBeNull()
    const clear = `$dir = '${work}'\nif (Test-Path $dir) { Remove-Item -LiteralPath (Join-Path $dir '_t1.ps1'),(Join-Path $dir '_test_history.json') -Force }`
    expect(guard.before(ps(clear), work)).toBeNull()
    expect(guard.before(ps(`$dir = '${work}'; Remove-Item (Join-Path $dir '_t1.ps1'),(Join-Path $dir '合同.docx')`), work)).toMatchObject({ kind: 'ask', reason: 'Luma: 要删除「合同.docx」' })
    expect(guard.before(ps(`$home2 = '${work}'; Remove-Item $unknown`), work)).toMatchObject({ kind: 'ask', reason: 'Luma: 要删除一些文件' })
    // What it handed over earlier is the owner's once they speak again.
    mkdirSync(join(root, 'luma', 'looks'), { recursive: true })
    writeFileSync(join(root, 'luma', 'looks', 's1.json'), JSON.stringify({ at: 0, places: [], began: Date.now() + 1_000 }))
    expect(guard.before(ps(clear), work)).toMatchObject({ kind: 'ask' })
  })

  it.each([
    ["$t = Join-Path $env:TEMP ('q_' + [guid]::NewGuid().ToString('N')); mkdir $t; Remove-Item -LiteralPath $t -Recurse -Force", null],
    ["foreach ($n in @('a','b')) { $p = Join-Path 'C:\\scratch' $n; if (Test-Path $p) { Remove-Item $p } }", null],
    ["$d = (Resolve-Path 'C:\\\\scratch').Path; $w = Join-Path $d 'w'; Remove-Item -Recurse $w", null],
    ["$d = Split-Path -Parent 'C:\\\\scratch\\\\a'; Remove-Item $d", 'delete'],
    ["Get-ChildItem -LiteralPath $env:TEMP -Directory -Filter '验收_*' | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }", null],
    ["Get-ChildItem $env:TEMP | Where-Object { $_.Name -like 'rt_*' } | % { Remove-Item $_ -Force }", null],
    ["$t = @(Get-ChildItem -LiteralPath $env:TEMP -Force | Where-Object { $_.Name -like 'rt_*' })\nforeach ($f in $t) { $full = [System.IO.Path]::GetFullPath($f.FullName); Remove-Item -LiteralPath $full -Recurse }", null],
    ["$t = @(Get-ChildItem 'C:\\Windows' | Where-Object { $_.Name -like 'x' })\nforeach ($f in $t) { Remove-Item $f.FullName }", 'delete'],
    ["Get-ChildItem 'C:\\Windows' -Filter *.ini | % { Remove-Item $_.FullName }", 'delete'],
    ["Get-ChildItem $env:TEMP -Recurse | % { Remove-Item $_ }", 'delete'],
    ["Get-ChildItem $env:TEMP | % { Get-Item C:\\Windows\\win.ini } | % { Remove-Item $_ }", 'delete'],
    ['Remove-Item $env:TEMP -Recurse', 'delete'],
    ["Remove-Item 'C:\\scratch\\..\\work' -Recurse", 'delete'],
    ["Remove-Item (Join-Path $env:TEMP ('..\\' + (Get-Random)))", 'delete'],
    ["Remove-Item C:\\scratch\\a.txt; & { Get-ChildItem | % { Remove-Item $_ } }", 'delete'],
    ["$x = $(Remove-Item b.txt); Remove-Item C:\\scratch\\a.txt", 'delete'],
    ["Remove-Item C:\\scratch\\a.txt; git push", 'publish'],
    ["$code = @'\nRemove-Item $q\n'@\nRemove-Item C:\\scratch\\a.txt", 'delete']
  ])('%s → %s', (script, expected) => expect(riskOfCommand(script, { cwd: 'C:\\work', scratch: ['C:\\scratch', tmpdir()] })?.kind ?? null).toBe(expected))
})

describe('copies and conflicts', () => {
  it('keeps what a write replaces, and puts it back', async () => {
    const file = join(root, 'work', '报告.md')
    writeFileSync(file, '原来的')
    const guard = createLumaGuard({ folder: join(root, 'luma'), sessionId: 's1' })
    expect(guard.before({ name: 'write', arguments: { file_path: file } }, root)).toBeNull()
    writeFileSync(file, '新的')
    const rows = await savedRows(join(root, 'luma', 'undo'))
    expect(await restoreRows(rows, join(root, 'luma', 'undo'))).toEqual([file])
    expect(readFileSync(file, 'utf8')).toBe('原来的')
  })

  it('hands a busy worker the new requirements at its next step, once', () => {
    mkdirSync(join(root, 'luma', 'changes'), { recursive: true })
    writeFileSync(join(root, 'luma', 'changes', 's1.json'), JSON.stringify({ text: '改成两节' }))
    const guard = createLumaGuard({ folder: join(root, 'luma'), sessionId: 's1' })
    const step = { name: 'read', arguments: { file_path: 'a' } }
    expect(guard.before(step, root)).toMatchObject({ kind: 'deny', reason: expect.stringContaining('改成两节') })
    expect(guard.before(step, root)).toBeNull()
  })

  it('sends a Bot looking for hidden helpers to jobs the owner can see; a worker keeps its own', () => {
    const guard = createLumaGuard({ folder: join(root, 'luma'), sessionId: 's1' })
    const call = { name: 'subagent', arguments: { prompt: 'x' } }
    expect(guard.before(call, join(root, 'bots', 'bot-1'))).toMatchObject({ kind: 'deny', reason: expect.stringContaining('orca luma start') })
    expect(guard.before(call, join(root, 'work'))).toBeNull()
  })

  it('does not let a Bot stand by its helpers: it is called when they are done', () => {
    const guard = createLumaGuard({ folder: join(root, 'luma'), sessionId: 's1' })
    const run = (command: string) => guard.before({ name: 'pwsh', arguments: { command } }, join(root, 'bots', 'bot-1'))
    expect(run('Start-Sleep -Seconds 35; orca luma jobs')).toMatchObject({ kind: 'deny', reason: expect.stringContaining('结束这一轮') })
    expect(run('orca agent read x --json')).toMatchObject({ kind: 'deny' })
    expect(run('orca luma jobs')).toBeNull()
    expect(run("orca orchestration send --to 'dispatch:ctx_1' --body x")).toMatchObject({ reason: expect.stringContaining('orca luma add') })
    expect(run("orca orchestration send --to 'bot:财务' --type handoff --body x")).toBeNull()
    expect(run('Start-Process a.exe; Start-Sleep -Seconds 3')).toBeNull()
  })

  it('refuses to write over a file someone else changed after it was read', () => {
    const file = join(root, 'work', 'a.md')
    writeFileSync(file, '1')
    const guard = createLumaGuard({ folder: join(root, 'luma') })
    guard.after({ name: 'read', arguments: { file_path: file } }, root)
    writeFileSync(file, '主人改过')
    expect(guard.before({ name: 'edit', arguments: { file_path: file } }, root)).toMatchObject({ kind: 'deny' })
    expect(readFileSync(file, 'utf8')).toBe('主人改过')
  })

  it('keeps every file of a folder a command deletes', async () => {
    const folder = join(root, 'work', 'old')
    mkdirSync(folder)
    writeFileSync(join(folder, 'x.txt'), 'x')
    const guard = createLumaGuard({ folder: join(root, 'luma'), scratch: [] })
    const asked = guard.before({ name: 'pwsh', callId: 'c1', arguments: { command: `Remove-Item -Recurse '${folder}'` } }, root)
    expect(asked).toMatchObject({ kind: 'ask', reason: 'Luma: 要删除「old」' })
    rmSync(folder, { recursive: true })
    await restoreRows(await savedRows(join(root, 'luma', 'undo')), join(root, 'luma', 'undo'))
    expect(readFileSync(join(folder, 'x.txt'), 'utf8')).toBe('x')
  })

})
