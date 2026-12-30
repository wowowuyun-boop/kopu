// Orca's own chat records, opened to read and closed again: each Bot's turns with the owner, without the ones
// another Bot's letter started.
import { join } from 'node:path'
import type { Bot } from '../../shared/bot-types'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { isQuietBotResult } from '../../shared/bot-quiet-result'
import { readBotMail } from '../../shared/luma/bot-mail'
import { shownPages } from '../../shared/luma/handed-files'
import { SILENT_LINE } from '../../shared/luma/silent-line'
import { TIMER_LINE } from '../../shared/luma/timer-words'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import SyncDatabase from '../sqlite/sync-database'

export type JournalBot = Pick<Bot, 'id' | 'folderWorkspaceId'>
type OwnerWords = Partial<Pick<AgentJournalMessageItem, 'typedBy' | 'automationRun' | 'from' | 'command' | 'blocks' | 'origin'>>
export const isOwnerMessage = (message: OwnerWords | undefined): boolean =>
  Boolean(message && !message.from && !message.automationRun && !message.command && !message.origin)
type Saved = {
  observedAt?: number
  body?: Partial<AgentJournalMessageItem> & { name?: string; input?: unknown; state?: string }
}
export type OwnersTurn = {
  botId: string
  sessionId: string
  startedAt: number
  endedAt: number
  /** The last thing it said, which is what stays on screen. */
  said: string
  /** Pages it showed in its words along the way. */
  pages: string[]
  calls: { name: string; input: unknown; state?: string | undefined }[]
}

export const journalPath = (): string => join(getProfileUserDataPath(), 'agent-session-domain.db')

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

function withJournal<T>(path: string, work: (db: InstanceType<typeof SyncDatabase>) => T): T {
  const db = new SyncDatabase(path, { readonly: true, fileMustExist: true })
  try {
    return work(db)
  } finally {
    db.close()
  }
}

/** Finished turns whose words are the owner's to see, oldest first; those ended after `since`. */
export function ownersTurns(bots: readonly JournalBot[], since: number, path = journalPath()): OwnersTurn[] {
  return withJournal(path, (db) => {
    const turns = db.prepare(
      `SELECT c.session_id AS session, c.epoch AS epoch, t.item_id AS turn, t.turn_completed_at AS ended,
         json_extract(t.payload_json, '$.body.startedAt') AS started, o.payload_json AS opener
       FROM journal_chat_state c
       JOIN journal_items t ON t.session_id = c.session_id AND t.epoch = c.epoch AND t.kind = 'turn'
       LEFT JOIN journal_items o ON o.session_id = t.session_id AND o.epoch = t.epoch AND o.item_id = t.opener_item_id
       WHERE c.workspace_id = ? AND c.last_activity_at > ? AND t.turn_completed_at > ? ORDER BY t.ordinal`
    )
    const items = db.prepare(
      `SELECT kind, payload_json AS item FROM journal_items WHERE session_id = ? AND epoch = ? AND turn_item_id = ?
         AND subagent_row = 0 AND (kind = 'tool-call' OR (kind = 'message' AND message_role = 'assistant')) ORDER BY ordinal`
    )
    return bots.flatMap(({ id, folderWorkspaceId }) =>
      turns.all(folderWorkspaceKey(folderWorkspaceId), since, since).flatMap((row): OwnersTurn[] => {
        const opener = read(row.opener)
        const mail = readBotMail(opener.body?.from, textOf(opener))
        if (mail && mail.kind !== 'answer') {
          return []
        }
        const mine = items.all(String(row.session), String(row.epoch), String(row.turn))
        const said = mine
          .flatMap(({ kind, item }) => (kind === 'message' ? [textOf(read(item))] : []))
          .filter((text) => text && !isQuietBotResult(text))
        return [
          {
            botId: id,
            sessionId: String(row.session),
            startedAt: Number(row.started ?? row.ended),
            endedAt: Number(row.ended),
            said: said.at(-1) ?? '',
            pages: said.flatMap(shownPages),
            calls: mine.flatMap(({ kind, item }) => {
              const { body } = kind === 'tool-call' ? read(item) : {}
              return body?.name ? [{ name: body.name, input: body.input, state: body.state }] : []
            })
          }
        ]
      })
    )
  })
}

/** Pages a chat's replies showed in their own words, by name. */
export function pagesShownIn(sessionId: string, path = journalPath()): Set<string> {
  return withJournal(path, (db) =>
    new Set(
      db
        .prepare(
          `SELECT i.payload_json AS item FROM journal_chat_state c
           JOIN journal_items i ON i.session_id = c.session_id AND i.epoch = c.epoch
           WHERE c.session_id = ? AND i.kind = 'message' AND i.message_role = 'assistant' AND i.payload_json LIKE '%::orca-visual{%'`
        )
        .all(sessionId)
        .flatMap(({ item }) => shownPages(textOf(read(item))))
    )
  )
}

/** Lines Luma itself wrote into a chat for the owner: a finished job, a timer note. */
export function lumaLinesSince(bot: JournalBot, since: number, path = journalPath()): number {
  return withJournal(path, (db) =>
    Number(
      db
        .prepare(
          `SELECT count(*) AS lines FROM journal_chat_state c
           JOIN journal_items i ON i.session_id = c.session_id AND i.epoch = c.epoch
           WHERE c.workspace_id = ? AND c.last_activity_at > ? AND i.kind = 'status'
             AND (i.item_id LIKE 'orca:luma-job%' OR i.item_id LIKE 'orca:${SILENT_LINE}%' OR i.item_id LIKE 'orca:${TIMER_LINE}%')
             AND json_extract(i.payload_json, '$.observedAt') > ?`
        )
        .get(folderWorkspaceKey(bot.folderWorkspaceId), since, since)?.lines ?? 0
    )
  )
}
