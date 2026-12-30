import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import restoreScript from '../../../luma/restore.cjs'
import { listBackups, planRestore, runBackup } from './luma-backup'

let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'luma-backup-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const put = (path: string, text: string): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}
const get = (path: string): string => readFileSync(join(root, path), 'utf8')

function database(path: string, sql: string): DatabaseSync {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  const db = new DatabaseSync(join(root, path))
  db.exec(`PRAGMA journal_mode = WAL; ${sql}`)
  return db
}

const everyFile = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))

it('restores bots, notes and open databases to the backup, leaves sign-ins alone, and can go back', async () => {
  put('profile/bots/bot/MEMORY.md', '旧记忆')
  put('shared/skills/a.md', '共用')
  symlinkSync(join(root, 'shared/skills'), join(root, 'profile/bots/bot/skills'), 'junction')
  put('profile/luma/notebook.json', '{"revision":1}')
  put('profile/luma/private.json', '{"said":[{"text":"旧的"}]}')
  const records = ['tally', 'book', 'made-bots', 'bot-offers'].map((name) => `profile/luma/${name}.json`)
  records.forEach((name) => put(name, '{"kept":1}'))
  put('home/.claude-kopu/.credentials.json', 'claude-secret')
  put('profile/bots/bot/.claude-kopu/private.txt', 'claude-secret')
  put('profile/bots/bot/.claude.json', 'claude-secret')
  put('home/.dsh/.credentials.yaml', 'DEEPSEEK_API_KEY: sk-live-secret')
  put('home/.dsh/sessions/a/session.jsonl', '聊天')
  // Still open and unflushed, as while Luma runs.
  const db = database('profile/orchestration.db', "CREATE TABLE t(x); INSERT INTO t VALUES ('旧任务')")
  const payload = JSON.stringify({ opencodeSessionCookie: 'cookie-secret', theme: 'dark' })
  database(
    'profile/profiles/p/profile-state.db',
    `CREATE TABLE profile_state_documents(domain TEXT PRIMARY KEY, payload TEXT, content_hash TEXT);
     CREATE TABLE profile_state_document_parts(domain TEXT, payload TEXT, content_hash TEXT);
     INSERT INTO profile_state_documents VALUES ('settings', '${payload}', 'h')`
  ).close()
  const backup = await runBackup(root)
  db.close()

  const saved = everyFile(join(root, 'backups', backup.id))
  expect(saved.some((path) => path.includes('credentials'))).toBe(false)
  expect(saved.some((path) => /sk-live-secret|cookie-secret|claude-secret/.test(readFileSync(path, 'latin1')))).toBe(false)

  put('profile/bots/bot/MEMORY.md', '新记忆')
  put('profile/luma/private.json', '{"said":[]}')
  records.forEach((name) => put(name, '{"kept":2}'))
  put('profile/bots/bot-2/SOUL.md', '后来的')
  put('profile/agy-sessions/new/oauth-token', 'later-secret')
  database('profile/orchestration.db', "UPDATE t SET x = '新任务'").close()
  await planRestore(root, backup.id)
  const done = restoreScript.restore(root)

  expect(get('profile/bots/bot/MEMORY.md')).toBe('旧记忆')
  expect(get('profile/luma/private.json')).toContain('旧的')
  expect(records.map((name) => JSON.parse(get(name)))).toEqual(records.map(() => ({ kept: 1 })))
  expect(readdirSync(join(root, 'profile/bots'))).toEqual(['bot'])
  const restored = new DatabaseSync(join(root, 'profile/orchestration.db'))
  expect(restored.prepare('SELECT x FROM t').get()).toMatchObject({ x: '旧任务' })
  restored.close()
  expect(get('home/.dsh/.credentials.yaml')).toContain('sk-live-secret')
  const state = new DatabaseSync(join(root, 'profile/profiles/p/profile-state.db'))
  const row = state.prepare('SELECT payload, content_hash FROM profile_state_documents').get()
  state.close()
  expect(JSON.parse(String(row?.payload))).toEqual({ opencodeSessionCookie: '', theme: 'dark' })
  expect(row?.content_hash).toBe(createHash('sha256').update(String(row?.payload)).digest('hex'))

  expect((await listBackups(root)).map((entry) => entry.reason)).toContain('before-restore')

  expect(everyFile(join(root, 'backups')).some((path) => path.includes('oauth-token'))).toBe(false)
  expect(restoreScript.restore(root)).toBeNull()
  await planRestore(root, done?.aside ?? '')
  restoreScript.restore(root)
  expect(get('profile/bots/bot/MEMORY.md')).toBe('新记忆')
})

it('changes nothing when a backup is damaged', async () => {
  put('profile/bots/bot/MEMORY.md', '旧')
  const backup = await runBackup(root)
  writeFileSync(join(root, 'backups', backup.id, 'profile/bots/bot/MEMORY.md'), '坏')
  put('profile/bots/bot/MEMORY.md', '现在')
  await planRestore(root, backup.id)
  expect(() => restoreScript.restore(root)).toThrow('已损坏')
  expect(get('profile/bots/bot/MEMORY.md')).toBe('现在')
})

it('keeps the newest few', async () => {
  put('profile/bots/bot/MEMORY.md', 'x')
  for (let n = 0; n < 9; n += 1) {
    await runBackup(root, 'auto', new Date(2026, 0, 1, 0, n))
  }
  const kept = await listBackups(root)
  expect(kept).toHaveLength(7)
  expect(kept[0]?.at).toBe(new Date(2026, 0, 1, 0, 8).getTime())
})

it('keeps the workspace apart, shares what did not change, and puts back only what is missing', async () => {
  const work = mkdtempSync(join(tmpdir(), 'luma-work-'))
  put('profile/bots/bot/MEMORY.md', '记忆')
  mkdirSync(join(work, '网页', 'node_modules'), { recursive: true })
  writeFileSync(join(work, '账.xlsx'), '一')
  writeFileSync(join(work, '网页', 'a.html'), '页')
  writeFileSync(join(work, '网页', 'node_modules', 'x.js'), 'x')
  const first = await runBackup(root, 'manual', new Date(2026, 0, 1), work)
  const second = await runBackup(root, 'manual', new Date(2026, 0, 2), work)
  const saved = (id: string): string[] => everyFile(join(root, 'backups', id, 'workspace'))
  expect(saved(second.id)).toHaveLength(2)
  expect(statSync(saved(second.id)[0]!).ino).toBe(statSync(saved(first.id)[0]!).ino)

  writeFileSync(join(work, '账.xlsx'), '主人后来改的')
  rmSync(join(work, '网页'), { recursive: true })
  await planRestore(root, second.id)
  restoreScript.restore(root)
  expect(readFileSync(join(work, '账.xlsx'), 'utf8')).toBe('主人后来改的')
  expect(readFileSync(join(work, '网页', 'a.html'), 'utf8')).toBe('页')
  rmSync(work, { recursive: true, force: true })
})
