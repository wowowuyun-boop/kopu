// New requirements for a worker in the middle of a turn. Its guard reads them before its next tool call, so work
// on the old ones stops there; a worker that ends its turn first gets them as ordinary mail.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { botOfSession } from '../bots/bot-session-tabs'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { lumaRuntime } from './luma-runtime'
import { lumaFolder } from './luma-store'

const latest = new Map<string, string>()
const fileOf = (sessionId: string): string => join(lumaFolder(), 'changes', `${sessionId}.json`)

const inTurn = (sessionId: string): boolean =>
  getStructuredAgentSessionHost()?.readStatusSummary(sessionId)?.status === 'working'

/** Whether this chat's agent runs Luma's guard and is busy now. */
export const readsChangesMidTurn = (sessionId: string): boolean =>
  getStructuredAgentSessionHost()?.deps.store.getRecord(sessionId)?.provider === 'dsh' && inTurn(sessionId)

/** Leaves `change` for the worker; resolves true once it was read, false when its turn ended without reading it.
 *  `along`: beside words not read yet, rather than in their place. */
export async function leaveChange(sessionId: string, change: string, along = false): Promise<boolean> {
  const path = fileOf(sessionId)
  mkdirSync(dirname(path), { recursive: true })
  const unread = along && existsSync(path) ? latest.get(sessionId) : undefined
  const text = unread ? `${unread}\n\n${change}` : change
  // A later change replaces one not read yet: only the newest requirements count.
  writeFileSync(path, JSON.stringify({ text }))
  latest.set(sessionId, text)
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 500))
    if (!existsSync(path)) {
      return true
    }
    if (!inTurn(sessionId)) {
      rmSync(path, { force: true })
      return false
    }
    if (latest.get(sessionId) !== text) {
      return true
    }
  }
}

/** What the owner says while their Bot is busy waits its turn as a message; the Bot also hears it before its next
 *  step, so work on the old wish stops there. */
export function heardWhileBusy(sessionId: string, body: Pick<AgentJournalMessageItem, 'blocks'>): void {
  const runtime = lumaRuntime()
  const said = body.blocks.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n').trim()
  if (!said || !runtime || !botOfSession(runtime.bots, sessionId) || !readsChangesMidTurn(sessionId)) {
    return
  }
  void leaveChange(
    sessionId,
    `主人在你忙的时候说：「${said}」\n要是改要求，手上的马上按这句调整，已经派出去的用 orca luma add 转告；要停就停；是别的事就先接着做手上的。这句话等你这一轮结束还会再到一次，到时已经照做了就只回一句。`,
    true
  ).catch((error: unknown) => console.warn('[luma] words said meanwhile not passed on', error))
}
