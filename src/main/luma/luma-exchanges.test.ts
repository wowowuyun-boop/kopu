import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import SyncDatabase from '../sqlite/sync-database'
import { lettersOf } from './luma-exchanges'

const folder = mkdtempSync(join(tmpdir(), 'luma-letters-'))
afterEach(() => rmSync(folder, { recursive: true, force: true }))
const ASKER = 'e54b0210-cd9d-4f1a-b0a7-31c105655713'
const OTHER = '36ea270a-42ea-420b-8bc7-fbaa4d259cce'

it('pairs each question a Bot sent with its first answer, and leaves other mail out', () => {
  const path = join(folder, 'orchestration.db')
  const db = new SyncDatabase(path)
  db.exec(`CREATE TABLE messages (id TEXT, from_handle TEXT, to_handle TEXT, body TEXT, type TEXT, thread_id TEXT, payload TEXT,
    sequence INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, reply_to TEXT, whole_offer_operation_id TEXT)`)
  const add = db.prepare('INSERT INTO messages (id, from_handle, to_handle, body, type, thread_id, payload, created_at, reply_to, whole_offer_operation_id) VALUES (?,?,?,?,?,?,?,?,?,?)')
  const [me, them] = [`orca_session_id:${ASKER}`, `orca_session_id:${OTHER}`]
  const asked = '{"botRequest":{"from":"运维"}}'
  add.run('q1', me, them, ' 还有多少钱？ ', 'question', null, asked, '2026-12-24 13:37:57', null, '1798119477185-ab')
  add.run('a1', them, me, '3000', 'status', 'q1', null, '2026-12-24 13:38:04', 'q1', '1798119484885-cd')
  add.run('a2', them, me, '再补一句', 'status', 'q1', null, '2026-12-24 13:39:00', 'q1', null)
  add.run('q2', me, them, '哪天走？', 'question', null, asked, '2026-12-24 13:40:00', null, null)
  add.run('h1', me, them, '交给你了', 'handoff', null, asked, '2026-12-24 13:41:00', null, null)
  add.run('q3', them, me, '你呢？', 'question', null, asked, '2026-12-24 13:42:00', null, null)
  // Orca's own word that nothing is coming.
  add.run('n2', them, me, '财务 ended its turn without answering your question', 'status', 'q2', '{"botRequestNotice":"q2"}', '2026-12-24 13:45:00', 'q2', null)
  db.close()
  expect(lettersOf(ASKER, path)).toEqual([
    { id: 'q1', sessionId: ASKER, to: them, question: '还有多少钱？', at: 1798119477185, answer: '3000', answeredAt: 1798119484885, noticedAt: null },
    { id: 'q2', sessionId: ASKER, to: them, question: '哪天走？', at: Date.UTC(2026, 11, 24, 13, 40), answer: null, answeredAt: null, noticedAt: Date.UTC(2026, 11, 24, 13, 45) }
  ])
})
