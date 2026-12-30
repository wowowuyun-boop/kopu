// 等你决定：软件自己问的，暖黄只有这里用。聊天和「今天」是同一张；问什么、算不算数都走原来那套权限询问。
import { useState } from 'react'
import type { AgentJournalPromptOption } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { LumaApprovalWords } from '../../../../../shared/luma/approval-words'
import { decidedLine, type DecidedHow } from '../../../../../shared/luma/cards/decided-words'
import { CardButton, CardMore, CardShell } from './CardShell'

type Option = Pick<AgentJournalPromptOption, 'id' | 'label' | 'intent'>

/** Which of the options are its yes and its no, and whether there is more to pick from than those. */
export function askOptions(options: readonly Option[], careful: boolean): { yes?: Option; no?: Option; always?: Option; more: boolean } {
  const yes =
    options.find((option) => option.intent === 'allow_once') ??
    options.find((option) => option.intent?.startsWith('allow')) ??
    options[0]
  const no = options.find((option) => option !== yes && (option.intent?.startsWith('reject') || !option.intent))
  const always = careful ? undefined : options.find((option) => option !== yes && option.intent === 'allow_always')
  return { ...(yes ? { yes } : {}), ...(no ? { no } : {}), ...(always ? { always } : {}), more: always !== undefined }
}

export function AskCard({
  who,
  options,
  words,
  busy,
  line,
  good,
  onChoose
}: {
  /** Whose question it is, where that is not plain from the place. */
  who?: React.ReactNode
  options: readonly Option[]
  words: LumaApprovalWords
  busy: boolean
  line: string | null
  good: boolean
  onChoose: (optionId: string, line: string, yes: boolean) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const { yes, no, always } = askOptions(options, words.careful === true)
  const choose = (option: Option, how: DecidedHow): void => onChoose(option.id, decidedLine(words, how), how !== 'no')
  return (
    <CardShell tone="ask" label="待确认" line={line} good={good}>
      <div className="lm-card-head" data-who={who ? '' : undefined}>
        {who}
        <b>{words.ask}</b>
      </div>
      {words.why || words.detail ? (
        <div className="lm-card-box">
          <div className="lm-card-row">
            <span className="lm-card-grow">
              {words.why ? <span>{words.why}</span> : null}
              {words.detail ? (
                <CardMore open={open} onOpen={setOpen}>
                  {words.detail}
                </CardMore>
              ) : null}
            </span>
          </div>
        </div>
      ) : null}
      <div className="lm-card-btns">
        {[
          { option: yes, how: 'yes' as const, label: words.yes, main: !words.careful },
          { option: no, how: 'no' as const, label: words.no, main: words.careful === true }
        ]
          .toSorted((a, b) => Number(b.main) - Number(a.main))
          .map(({ option, how, label, main }) =>
            option ? (
              <CardButton key={option.id} main={main} disabled={busy} onClick={() => choose(option, how)}>
                {label}
              </CardButton>
            ) : null
          )}
      </div>
      {always ? (
        <button type="button" className="lm-card-more" disabled={busy} onClick={() => choose(always, 'always')}>
          始终允许此类操作
        </button>
      ) : null}
    </CardShell>
  )
}
