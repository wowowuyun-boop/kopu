// 要主人决定的事：像平常说话一样问一句，下面最多两个按钮；直接打字也算回答。
import { useState } from 'react'
import type { AgentJournalQuestion } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type {
  AgentSessionPromptResponse,
  AgentSessionQuestionAnswer
} from '../../../../shared/agent-session/requests/prompts/agent-session-question-answer'
import { agentSessionPromptQuestions } from '../../../../shared/agent-session/requests/prompts/agent-session-question-answer'
import type { StructuredPromptItem } from '../../../../shared/agent-session/view/structured-agent-session-message-projection'
import { chatApprovalFromJournal } from '../../../../shared/native-chat/input/native-chat-interactive-prompt'
import { approvalWords } from '../../../../shared/luma/approval-words'
import { answeredLine, decidedLine } from '../../../../shared/luma/cards/decided-words'
import { AskCard } from './cards/AskCard'
import { CardChoices } from './cards/CardChoices'
import { CardButton, CardShell } from './cards/CardShell'

export type LumaSaid = { line: string; yes: boolean }
type Respond = (response: AgentSessionPromptResponse, said: LumaSaid) => void

export function QuestionCard({
  who,
  question,
  busy,
  line,
  onAnswer
}: {
  who?: React.ReactNode
  question: AgentJournalQuestion
  busy: boolean
  line: string | null
  onAnswer: (answer: AgentSessionQuestionAnswer) => void
}): React.JSX.Element {
  const [picked, setPicked] = useState<readonly string[]>([])
  const { multiSelect: many = false, options } = question
  const answer = (optionIds: string[]): void => onAnswer({ questionId: question.id, optionIds })
  const few = !many && options.length <= 2
  const chosen = many || picked.length > 0 ? picked : options.slice(0, 1).map(({ id }) => id)
  return (
    <CardShell tone="ask" label="待确认" line={line}>
      <div className="lm-card-head" data-who={who ? '' : undefined}>
        {who}
        <b>{question.question}</b>
      </div>
      {few ? (
        options.some(({ description }) => description) ? (
          <div className="lm-card-box" data-lines="">
            {options.map(({ id, label, description }) => (
              <div key={id} className="lm-card-row">
                <span className="lm-card-grow">
                  {label}
                  {description ? <small>{description}</small> : null}
                </span>
              </div>
            ))}
          </div>
        ) : null
      ) : (
        <CardChoices
          label={question.question}
          items={options.map(({ id, label, description }) => ({ id, title: label, note: description ?? '', trailing: '', lines: [] }))}
          many={many}
          on={chosen}
          onPick={setPicked}
        />
      )}
      <div className="lm-card-btns">
        {few ? (
          options.map(({ id, label }, index) => (
            <CardButton key={id} main={index === 0} disabled={busy} onClick={() => answer([id])}>
              {label}
            </CardButton>
          ))
        ) : (
          <CardButton main disabled={busy || chosen.length === 0} onClick={() => answer([...chosen])}>
            确定
          </CardButton>
        )}
      </div>
    </CardShell>
  )
}

/** What was picked, by the words on it. */
export const answerWords = (questions: readonly AgentJournalQuestion[], answers: readonly AgentSessionQuestionAnswer[]): string =>
  answeredLine(
    answers.map(({ questionId, optionIds, other }) => {
      const options = questions.find(({ id }) => id === questionId)?.options ?? []
      return other ?? options.filter(({ id }) => optionIds.includes(id)).map(({ label }) => label).join('、')
    })
  )

/** Several questions are asked one after another, and go back together. */
export function LumaPrompt({
  prompt,
  busy,
  said,
  respond,
  step
}: {
  prompt: StructuredPromptItem
  busy: boolean
  /** How it was answered: it folds into that line. */
  said: LumaSaid | null
  respond: Respond
  step: LumaPromptStep
}): React.JSX.Element | null {
  if (prompt.body.kind === 'approval') {
    return (
      <AskCard
        options={prompt.body.options}
        words={approvalWords(chatApprovalFromJournal(prompt.body))}
        busy={busy}
        line={said?.line ?? null}
        good={said?.yes ?? true}
        onChoose={(optionId, line, yes) => respond({ kind: 'option', optionId }, { line, yes })}
      />
    )
  }
  const questions = agentSessionPromptQuestions(prompt.body)
  const question = questions[Math.min(step.answers.length, questions.length - 1)]
  return question ? (
    <QuestionCard key={question.id} question={question} busy={busy} line={said?.line ?? null} onAnswer={step.answer} />
  ) : null
}

export type LumaPromptStep = {
  answers: readonly AgentSessionQuestionAnswer[]
  answer: (answer: AgentSessionQuestionAnswer) => void
  /** Typed words as the answer; null when only the buttons can answer. */
  type: ((text: string) => void) | null
}

export function useLumaPromptStep(
  prompt: StructuredPromptItem | null,
  respond: Respond
): LumaPromptStep {
  const key = prompt ? `${prompt.itemId}:${prompt.revision}` : ''
  const [held, setHeld] = useState<{ key: string; answers: AgentSessionQuestionAnswer[] }>({
    key,
    answers: []
  })
  const answers = held.key === key ? held.answers : []
  if (!prompt) {
    return { answers, answer: () => {}, type: null }
  }
  if (prompt.body.kind === 'approval') {
    const no = prompt.body.options.find((option) => option.intent?.startsWith('reject'))
    const words = approvalWords(chatApprovalFromJournal(prompt.body))
    return {
      answers,
      answer: () => {},
      // Words instead of a click mean "not like that, do this".
      type: no ? (feedback) => respond({ kind: 'option', optionId: no.id, feedback }, { line: decidedLine(words, 'no', feedback), yes: false }) : null
    }
  }
  const questions = agentSessionPromptQuestions(prompt.body)
  const question = questions[answers.length]
  const answer = (next: AgentSessionQuestionAnswer): void => {
    const all = [...answers, next]
    if (all.length >= questions.length) {
      respond({ kind: 'answers', answers: all }, { line: answerWords(questions, all), yes: true })
    } else {
      setHeld({ key, answers: all })
    }
  }
  return {
    answers,
    answer,
    type: question?.freeTextQuestionId
      ? (other) => answer({ questionId: question.id, optionIds: [], other })
      : null
  }
}
