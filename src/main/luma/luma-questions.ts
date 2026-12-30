// What a chat's agent waits on the owner for, as the interface asks it: one sentence and at most two buttons.
import type { LumaQuestion } from '../../shared/luma/luma-contract'
import { approvalWords } from '../../shared/luma/approval-words'
import { chatApprovalFromJournal } from '../../shared/native-chat/input/native-chat-interactive-prompt'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { structuredAgentSessionPayloadFingerprint } from '../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { LumaError } from './luma-store'

async function pending(sessionId: string): Promise<AgentJournalRenderItem | null> {
  const work = await getStructuredAgentSessionHost()?.currentWork(sessionId)
  return work?.requestProjection(sessionId).items[0] ?? null
}

export async function questionOf(sessionId: string, jobId: string | null): Promise<LumaQuestion | null> {
  const item = await pending(sessionId).catch(() => null)
  const body = item?.body
  if (!item || !body) {
    return null
  }
  if (body.kind === 'approval') {
    const allow = body.options.find((option) => option.intent === 'allow_once')
    const refuse = body.options.find((option) => option.intent === 'reject_once')
    const words = approvalWords(chatApprovalFromJournal(body))
    const yes = allow ? [{ id: allow.id, label: words.yes, recommended: !words.careful }] : []
    const no = refuse
      ? [{ id: refuse.id, label: words.no, recommended: words.careful === true }]
      : []
    return {
      id: item.itemId,
      sessionId,
      jobId,
      kind: 'approval',
      text: words.why ? `${words.why}\n${words.ask}` : words.ask,
      detail: words.detail,
      options: words.careful ? [...no, ...yes] : [...yes, ...no]
    }
  }
  return body.kind === 'question'
    ? {
        id: item.itemId,
        sessionId,
        jobId,
        kind: 'question',
        text: body.question,
        detail: null,
        options: body.options.slice(0, 2).map((option, index) => ({
          id: option.id,
          label: option.label,
          recommended: index === 0
        }))
      }
    : null
}

/** The owner's press on one of a question's buttons. */
export async function answerQuestion(sessionId: string, itemId: string, optionId: string): Promise<void> {
  const host = getStructuredAgentSessionHost()
  const item = await pending(sessionId)
  const fence = host?.deps.store.getConversation(sessionId)?.currentFence
  if (!host || fence === undefined || !item || item.itemId !== itemId) {
    throw new LumaError('question_closed', '问题已关闭，无需回答。')
  }
  const kind = item.body.kind === 'approval' ? 'approval' : 'question'
  const fields = { itemId, expectedRevision: item.revision, optionId }
  const result = await host.respondToPrompt(
    { callerKey: 'luma-owner' },
    {
      envelope: {
        sessionId,
        clientOperationId: mintAgentSessionOperationId(Date.now()),
        expectedRuntimeFence: fence,
        payloadFingerprint: structuredAgentSessionPayloadFingerprint({
          method: `agentSession.respondTo:${kind}`,
          sessionId,
          fields
        })
      },
      kind,
      ...fields
    }
  )
  if (!result.ok) {
    throw new LumaError('question_closed', '回答发送失败，请重试。')
  }
}
