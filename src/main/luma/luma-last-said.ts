// The left column's line for a chat whose newest turn was another Bot's letter: what the owner and this Bot last
// said to each other, read from the chat's journal, so chats from before this change are right too.
import { join } from 'node:path'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionConversationView } from '../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { isQuietBotResult } from '../../shared/bot-quiet-result'
import { isMailText, mailKind, readBotMail } from '../../shared/luma/bot-mail'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import SyncDatabase from '../sqlite/sync-database'
import { askedLine } from './luma-asked-line'
import { isOwnerMessage } from './luma-journal'

export type LastSaid = { asked: string | null; said: string | null; at: number }

const TURNS = 40
const KEPT = 500
const known = new Map<string, LastSaid | null>()

type Saved = { observedAt?: number; body?: Partial<AgentJournalMessageItem> }
const read = (json: unknown): Saved => {
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Orca's own journal rows; every field read is optional.
    return JSON.parse(String(json)) as Saved
  } catch {
    return {}
  }
}
const textOf = ({ body }: Saved): string =>
  (body?.blocks ?? []).flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n').trim()

export function ownersLast(sessionId: string, path = join(getProfileUserDataPath(), 'agent-session-domain.db')): LastSaid | null {
  const db = new SyncDatabase(path, { readonly: true, fileMustExist: true })
  try {
    const turns = db
      .prepare(
        `SELECT t.item_id AS turn, o.payload_json AS opener FROM journal_chat_state c
         JOIN journal_items t ON t.session_id = c.session_id AND t.epoch = c.epoch AND t.kind = 'turn'
         JOIN journal_items o ON o.session_id = t.session_id AND o.epoch = t.epoch AND o.item_id = t.opener_item_id
         WHERE c.session_id = ? ORDER BY t.ordinal DESC LIMIT ${TURNS}`
      )
      .all(sessionId)
    const replies = db.prepare(
      `SELECT i.payload_json AS reply FROM journal_chat_state c
       JOIN journal_items i ON i.session_id = c.session_id AND i.epoch = c.epoch AND i.turn_item_id = ?
       WHERE c.session_id = ? AND i.kind = 'message' AND i.message_role = 'assistant' ORDER BY i.ordinal DESC LIMIT 5`
    )
    for (const row of turns) {
      const opener = read(row.opener)
      const mail = readBotMail(opener.body?.from, textOf(opener))
      if (mail && mail.kind !== 'answer') {
        continue
      }
      const reply = replies
        .all(String(row.turn), sessionId)
        .map((entry) => read(entry.reply))
        .find((entry) => textOf(entry) && !isQuietBotResult(textOf(entry)))
      const asked = isOwnerMessage(opener.body) ? textOf(opener) : ''
      if (reply || asked) {
        return { asked: asked || null, said: reply ? textOf(reply) : null, at: reply?.observedAt ?? opener.observedAt ?? 0 }
      }
    }
    return null
  } finally {
    db.close()
  }
}

/** Whether this Bot has said anything of its own in this chat since `since`, silence marks aside. */
export function saidSince(sessionId: string, since: number, path = join(getProfileUserDataPath(), 'agent-session-domain.db')): boolean {
  const db = new SyncDatabase(path, { readonly: true, fileMustExist: true })
  try {
    return db
      .prepare(
        `SELECT i.payload_json AS reply FROM journal_chat_state c
         JOIN journal_items i ON i.session_id = c.session_id AND i.epoch = c.epoch
         WHERE c.session_id = ? AND i.kind = 'message' AND i.message_role = 'assistant' ORDER BY i.ordinal DESC LIMIT 8`
      )
      .all(sessionId)
      .map((row) => read(row.reply))
      .some((entry) => (entry.observedAt ?? 0) >= since && textOf(entry) !== '' && !isQuietBotResult(textOf(entry)))
  } finally {
    db.close()
  }
}

/** The line to show in place of the newest turn's; null when the newest turn is the owner's to see. */
export function lineInsteadOfMail(record: Pick<AgentSessionConversationView, 'sessionId' | 'lastTurn' | 'createdAt'>): LastSaid | null {
  const turn = record.lastTurn
  if (!process.env.LUMA_ROOT || !turn?.prompt) {
    return null
  }
  // It asked another Bot and left the rest to the line that shows it: what it said last is from before.
  const waits = turn.state === 'settled' && (!turn.reply || isQuietBotResult(turn.reply)) ? askedLine(record.sessionId) : null
  if (waits) {
    return { asked: null, ...waits }
  }
  if (!isMailText(turn.prompt) && !(turn.reply && isQuietBotResult(turn.reply))) {
    return null
  }
  const said = turn.reply && !isQuietBotResult(turn.reply) ? turn.reply : null
  if (mailKind(turn.prompt) === 'answer' && said) {
    return { asked: null, said, at: turn.at }
  }
  const key = `${record.sessionId}:${turn.at}:${turn.state}`
  if (!known.has(key)) {
    if (known.size > KEPT) {
      known.clear()
    }
    try {
      known.set(key, ownersLast(record.sessionId))
    } catch (error) {
      console.warn('[luma] an earlier line could not be read', error)
      return { asked: null, said: null, at: record.createdAt }
    }
  }
  // It has only ever answered other Bots: that is no news for the owner, whenever it was.
  return known.get(key) ?? { asked: null, said: null, at: record.createdAt }
}
