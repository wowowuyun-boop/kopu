// Bot 做事途中留下的问题（它自己的事项里问的），在聊天里直接能答。
import { useState } from 'react'
import {
  isBotAskedItemWaiting,
  useBotItemLiveRead
} from '@/components/native-chat/bot-items/bot-item-live-read'
import { commentOnBotItem } from '@/components/bots/items/use-bot-items'
import type { BotRef } from '@/lib/bot-hosts'
import { botItemQuestionLine } from '../../../../shared/bots/bot-item-ask'
import { markdownPlainText } from '../../../../shared/markdown/markdown-plain-text'
import type { NativeChatBotAskedItem } from '../../../../shared/native-chat/transcript/bot-chat/native-chat-bot-chat-rows'
import { lumaError } from '../bots/bot-actions'

export function LumaAskedItem({
  bot,
  item
}: {
  bot: BotRef
  item: NativeChatBotAskedItem
}): React.JSX.Element {
  const live = useBotItemLiveRead(bot, item.uid)
  const waiting = isBotAskedItemWaiting(item, live)
  const [answers, setAnswers] = useState<readonly string[]>([])
  const [busy, setBusy] = useState(false)
  const question = live?.question ?? null
  const decisions = question?.decisions ?? []
  const decision = decisions[answers.length]
  const said = decision?.question ?? question?.gist ?? item.question

  const pick = async (label: string): Promise<void> => {
    const next = [...answers, label]
    if (next.length < decisions.length) {
      setAnswers(next)
      return
    }
    setBusy(true)
    const text =
      decisions.length > 1
        ? decisions
            .map((entry, index) => `${botItemQuestionLine(entry.question)} → ${next[index]}`)
            .join('\n')
        : label
    try {
      await commentOnBotItem(bot, item.uid, text, [], crypto.randomUUID(), item.questionId)
    } catch (error) {
      lumaError(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={waiting ? 'lm-b lm-q' : 'lm-b'} role="group" aria-label={waiting ? '待确认' : undefined}>
      <p>{markdownPlainText(said) || said}</p>
      {waiting && decision ? (
        <div className="lm-two">
          {decision.replies.map((reply, index) => (
            <button
              key={reply.label}
              type="button"
              className="lm-big"
              data-yes={reply.recommended || (index === 0 && !decision.replies.some((r) => r.recommended)) ? '' : undefined}
              disabled={busy}
              title={reply.detail}
              onClick={() => void pick(reply.label)}
            >
              {reply.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
