// 「今天 › 等你决定」单条卡片：直接复用聊天里的会话读取器与 respondToStructuredAgentSessionPrompt，
// 点一次只答一次、两边一起变；样子和聊天里是同一张卡。两个选项的在这里就能看详情、直接答，再多的「去看看」。
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store'
import { getSpeculativeStructuredAgentSessionReadOwner } from '@/components/native-chat/session/structured/read/structured-agent-session-read-owner'
import { useStructuredAgentSessionTransportState } from '@/components/native-chat/session/structured/use-structured-agent-session-transport-state'
import { respondToStructuredAgentSessionPrompt } from '@/components/native-chat/prompts/structured-agent-session-prompt-response'
import type { StructuredAgentSessionAction } from '@/components/native-chat/session/structured/writes/use-structured-agent-session-mutate'
import { structuredSessionOperationId } from '@/components/native-chat/session/structured/writes/structured-agent-session-operation-id'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import type { AgentSessionMutationResult } from '../../../../shared/agent-session/agent-session-wire'
import { structuredAgentSessionPayloadFingerprint } from '../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import {
  agentSessionPromptQuestions,
  type AgentSessionPromptResponse
} from '../../../../shared/agent-session/requests/prompts/agent-session-question-answer'
import {
  pendingStructuredSessionPrompts,
  type StructuredPromptItem
} from '../../../../shared/agent-session/view/structured-agent-session-message-projection'
import { approvalWords } from '../../../../shared/luma/approval-words'
import { chatApprovalFromJournal } from '../../../../shared/native-chat/input/native-chat-interactive-prompt'
import { LUMA_HOME } from '../backend/luma-calls'
import { lumaError, openLumaBot, openLumaChat } from '../bots/bot-actions'
import { LumaAvatar } from '../bots/LumaAvatar'
import { AskCard, askOptions } from '../chat/cards/AskCard'
import { noteDecided } from '../chat/cards/card-store'
import { CardButton, CardShell } from '../chat/cards/CardShell'
import { answerWords, QuestionCard, type LumaSaid } from '../chat/LumaAsk'
import { createPromptAnswerGuard, type TodayWaitingTarget } from './today-data'

const promptGuard = createPromptAnswerGuard()

function buildAction(sessionId: string, fence: number): StructuredAgentSessionAction {
  const write: StructuredAgentSessionAction['write'] = async <T,>(
    method: string,
    fingerprintMethod: string,
    fields: Record<string, unknown>,
    operationId?: string
  ) => {
    try {
      const result = await callStructuredAgentSession<AgentSessionMutationResult<T>>(
        LUMA_HOME,
        method,
        {
          envelope: {
            sessionId,
            clientOperationId: operationId ?? structuredSessionOperationId(),
            expectedRuntimeFence: fence,
            payloadFingerprint: structuredAgentSessionPayloadFingerprint({
              method: fingerprintMethod,
              sessionId,
              fields
            })
          },
          ...fields
        }
      )
      if (!result.ok) {
        return {
          kind: 'not-done',
          notice: result.refusal.message || '操作失败，请重试。',
          failure: { kind: 'refusal', code: result.refusal.code, message: result.refusal.message }
        } as never
      }
      return { kind: 'done', value: result.value }
    } catch (error) {
      lumaError(error)
      return { kind: 'dropped' }
    }
  }
  const mutate: StructuredAgentSessionAction['mutate'] = async <T,>(
    method: string,
    fingerprintMethod: string,
    fields: Record<string, unknown>,
    operationId?: string
  ) => {
    const outcome = await write<T>(method, fingerprintMethod, fields, operationId)
    if (outcome.kind === 'done') {
      return outcome.value
    }
    if (outcome.kind === 'not-done') {
      lumaError(new Error(outcome.notice))
    }
    return null
  }
  return { target: LUMA_HOME, write, mutate }
}

/** Mounted ONLY while 「今天」 is visible so hidden panels never subscribe to session journals. */
export function TodayDecisionItem({
  target
}: {
  target: TodayWaitingTarget
}): React.JSX.Element | null {
  const { bot, chatId, sessionId, isHome, fromWorker, workerTitle } = target
  const owner = useMemo(
    () => getSpeculativeStructuredAgentSessionReadOwner(sessionId, LUMA_HOME),
    [sessionId]
  )
  useEffect(() => {
    const release = owner.retain()
    const stop = owner.activate({
      getState: useAppStore.getState,
      showsReplyText: false,
      subscribeRetryNow: () => () => {}
    })
    return () => {
      stop()
      release()
    }
  }, [owner])

  const snapshot = useSyncExternalStore(owner.subscribe, owner.getSnapshot, owner.getSnapshot)
  const transportState = useStructuredAgentSessionTransportState(snapshot.state, true)
  const prompts = pendingStructuredSessionPrompts(transportState)
  const prompt: StructuredPromptItem | null = prompts[0] ?? null
  const [busy, setBusy] = useState(false)
  const [answered, setAnswered] = useState<(LumaSaid & { item: StructuredPromptItem }) | null>(null)

  // Prune accepted keys once retired from the live session.
  useEffect(() => {
    const active = new Set(prompts.map((p) => promptGuard.keyOf(sessionId, p.itemId, p.revision)))
    promptGuard.prune(active)
  }, [prompts, sessionId])

  const jumpToChat = (): void => {
    if (isHome) {
      openLumaBot(bot)
    } else {
      openLumaChat(bot, chatId)
    }
  }

  const answer = (item: StructuredPromptItem, response: AgentSessionPromptResponse, said: LumaSaid): void => {
    const fence = snapshot.state.fence
    if (fence === null || promptGuard.isLocked(sessionId, item.itemId, item.revision)) {
      return
    }
    setBusy(true)
    setAnswered({ item, ...said })
    void promptGuard
      .submit(sessionId, item.itemId, item.revision, async () => {
        const result = await respondToStructuredAgentSessionPrompt({
          item,
          response,
          action: buildAction(sessionId, fence)
        })
        return result !== null
      })
      .then((done) => {
        if (done) {
          noteDecided(sessionId, item.itemId, said.line, said.yes)
        } else {
          setAnswered(null)
        }
      })
      .finally(() => setBusy(false))
  }

  // What was answered here stays as its one line until the chat stops waiting and this whole item goes.
  const shown = prompt && prompt.itemId !== answered?.item.itemId ? prompt : (answered?.item ?? null)
  const said = shown !== null && shown === answered?.item ? answered : null

  // Answered in the chat, or no longer asked.
  if (!fromWorker && snapshot.state.status === 'ready' && !shown) {
    return null
  }

  const who = <LumaAvatar bot={bot} size={30} still />
  const goSee = (ask: string): React.JSX.Element => (
    <CardShell tone="ask" label="待确认" line={null}>
      <div className="lm-card-head" data-who="">
        {who}
        <b>{ask}</b>
      </div>
      <div className="lm-card-btns">
        <CardButton main onClick={jumpToChat}>
          查看
        </CardButton>
      </div>
    </CardShell>
  )

  // A helper of its is waiting, or the question is still being read.
  if (!shown) {
    return goSee(workerTitle ? `${workerTitle}，待确认` : `${bot.name}有事项待确认`)
  }

  if (shown.body.kind === 'approval') {
    const words = approvalWords(chatApprovalFromJournal(shown.body))
    return askOptions(shown.body.options, words.careful === true).more ? (
      goSee(words.ask)
    ) : (
      <AskCard
        key={shown.itemId}
        who={who}
        options={shown.body.options}
        words={words}
        busy={busy}
        line={said?.line ?? null}
        good={said?.yes ?? true}
        onChoose={(optionId, line, yes) => answer(shown, { kind: 'option', optionId }, { line, yes })}
      />
    )
  }

  const questions = agentSessionPromptQuestions(shown.body)
  const [first] = questions
  if (!first) {
    return null
  }
  return questions.length === 1 && !first.multiSelect && first.options.length > 0 && first.options.length <= 2 ? (
    <QuestionCard
      key={shown.itemId}
      who={who}
      question={first}
      busy={busy}
      line={said?.line ?? null}
      onAnswer={(one) => answer(shown, { kind: 'answers', answers: [one] }, { line: answerWords(questions, [one]), yes: true })}
    />
  ) : (
    goSee(first.question)
  )
}
