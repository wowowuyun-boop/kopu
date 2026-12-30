import { useCallback, useEffect, useRef } from 'react'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import type { Bot } from '../../../../shared/bot-types'
import type { LumaBotCard } from '../../../../shared/luma/views'
import { forgetLine } from '../backend/luma-calls'
import { LumaIcon } from '../icons'
import { lumaError } from './bot-actions'

/** Reusable inner memory list (facts + private badge + delete + notes) used inside the profile panel. */
export function BotMemoryContent({
  bot,
  card,
  onChanged,
  onAskingChange
}: {
  bot: Bot
  card: LumaBotCard
  onChanged: () => Promise<void>
  onAskingChange?: (asking: boolean) => void
}): React.JSX.Element {
  const confirm = useConfirmationDialog()
  const forget = async (fact: LumaBotCard['facts'][number]): Promise<void> => {
    onAskingChange?.(true)
    const sure = await confirm({
      title: '删除这条记忆？',
      description: fact.text,
      confirmLabel: '删除',
      confirmVariant: 'destructive'
    })
    onAskingChange?.(false)
    if (sure) {
      await forgetLine(bot.id, fact.line).catch(lumaError)
      await onChanged()
    }
  }
  return (
    <>
      <p className="lm-panel-hint">
        {card.facts.length + card.notes.length === 0
          ? '暂无记忆。对话中的日期、预算和偏好会自动记录。'
          : '记忆来自对话，可随时删除。'}
      </p>
      <ul className="lm-facts">
        {card.facts.map((fact) => (
          <li key={fact.line}>
            <span>
              {fact.text}
              <small>
                {fact.date ?? ''}
                {fact.alone ? (
                  <em title="其他 Bot 无法访问">
                    <LumaIcon name="lock" />
                    私密
                  </em>
                ) : null}
              </small>
            </span>
            <button
              type="button"
              className="lm-tool"
              aria-label={`删除：${fact.text}`}
              title="删除记忆"
              onClick={() => void forget(fact)}
            >
              <LumaIcon name="bin" />
            </button>
          </li>
        ))}
      </ul>
      {card.notes.length > 0 ? (
        <>
          <h3 className="lm-panel-subh">笔记</h3>
          {card.notes.map(({ name, text }) => (
            <details key={name} className="lm-note">
              <summary>
                {name}
                <LumaIcon name="right" />
              </summary>
              <p>{text}</p>
            </details>
          ))}
        </>
      ) : null}
    </>
  )
}

/** Everything it wrote down about the owner, each line theirs to take back. */
export function BotMemory({
  bot,
  card,
  onChanged,
  onClose
}: {
  bot: Bot
  card: LumaBotCard
  onChanged: () => Promise<void>
  onClose: () => void
}): React.JSX.Element {
  const close = useRef<HTMLButtonElement>(null)
  const asking = useRef(false)
  useEffect(() => {
    close.current?.focus()
  }, [])
  const onKey = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !asking.current) {
        event.preventDefault()
        onClose()
      }
    },
    [onClose]
  )
  useEffect(() => {
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onKey])
  return (
    <aside className="lm-drawer" aria-label={`${bot.name}的记忆`}>
      <button ref={close} type="button" className="lm-round" aria-label="关闭" title="关闭（Esc）" onClick={onClose}>
        <LumaIcon name="close" />
      </button>
      <h2>{bot.name}的记忆</h2>
      <BotMemoryContent
        bot={bot}
        card={card}
        onChanged={onChanged}
        onAskingChange={(next) => {
          asking.current = next
        }}
      />
    </aside>
  )
}
