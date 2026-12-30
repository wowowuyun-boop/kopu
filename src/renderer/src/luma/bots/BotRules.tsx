// 资料栏「规则」页：主人写给这个 Bot 的几句话，点一句就改。下面锁着的几条跟着权限走，说的都是真会做到的。
import { useEffect, useRef, useState } from 'react'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import type { Bot } from '../../../../shared/bot-types'
import { ALWAYS_KEPT, RULE_CHARS, type LumaBook, type LumaBookChange, type LumaRule } from '../../../../shared/luma/book'
import { changeBook, readBook } from '../backend/book-calls'
import { LumaIcon } from '../icons'
import { lumaError } from './bot-actions'
import { SavedMark } from './SavedMark'
import './book.css'

const TRIES = ['说短一点', '先说结论', '拿不准就直说']
const SAVED_MS = 1280

export function BotRules({
  bot,
  book,
  onAskingChange
}: {
  bot: Bot
  book: LumaBook
  /** While something is being written or asked, Esc is not for the panel. */
  onAskingChange?: (asking: boolean) => void
}): React.JSX.Element {
  const confirm = useConfirmationDialog()
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null)
  const [draft, setDraft] = useState('')
  const [saved, setSaved] = useState<{ id: string; seq: number } | null>(null)
  const [look, setLook] = useState<string | null>(null)
  /** The one being written; leaving the box, 「好了」 and Enter all save, and only the first of them counts. */
  const editing = useRef<string | null>(null)
  /** One change after another, however fast they are pressed. */
  const tail = useRef<Promise<unknown>>(Promise.resolve())
  const adding = useRef<HTMLTextAreaElement>(null)
  // The locked lines go by the permission, which may have been changed anywhere since this was read.
  useEffect(() => void readBook(bot.id), [bot.id])
  const writing = edit !== null
  useEffect(() => {
    onAskingChange?.(writing)
    return () => onAskingChange?.(false)
  }, [writing, onAskingChange])
  useEffect(() => {
    if (saved) {
      const timer = window.setTimeout(() => setSaved(null), SAVED_MS)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [saved])

  const change = (next: LumaBookChange): Promise<LumaBook | null> => {
    const run = tail.current.then(() =>
      changeBook(next).catch((error: unknown) => {
        lumaError(error)
        return null
      })
    )
    tail.current = run
    return run
  }
  const write = (rule: Pick<LumaRule, 'id' | 'text'>): void => {
    editing.current = rule.id
    setEdit({ id: rule.id, text: rule.text })
  }
  const save = async (): Promise<void> => {
    if (!edit || editing.current !== edit.id) {
      return
    }
    editing.current = null
    const now = { ...edit, text: edit.text.trim() }
    const was = book.rules.find(({ id }) => id === now.id)
    setEdit(null)
    // Emptied is not deleted: that is asked about.
    if (now.text && was && now.text !== was.text) {
      if (await change({ do: 'rule-edit', botId: bot.id, id: now.id, text: now.text })) {
        setSaved((last) => ({ id: now.id, seq: (last?.seq ?? 0) + 1 }))
      } else {
        // Not saved, so not lost either.
        write(now)
      }
    }
  }
  const add = async (words: string): Promise<void> => {
    const text = words.trim()
    if (!text) {
      return
    }
    const after = await change({ do: 'rule-add', botId: bot.id, text })
    if (after) {
      setDraft('')
      setLook(after.rules.find((rule) => rule.text === text)?.id ?? null)
      adding.current?.focus({ preventScroll: true })
    }
  }
  const drop = async ({ id, text }: LumaRule): Promise<void> => {
    onAskingChange?.(true)
    const sure = await confirm({ title: '删除这条规则？', description: text, confirmLabel: '删除', confirmVariant: 'destructive' })
    onAskingChange?.(false)
    if (sure) {
      await change({ do: 'rule-drop', botId: bot.id, id })
    }
  }

  return (
    <>
      <p className="lm-panel-hint">{book.rules.length > 0 ? '以下规则将持续生效。' : '暂无规则。添加规则以指定执行要求。'}</p>
      <div className="lm-bot-card">
        {book.rules.map((rule) =>
          edit?.id === rule.id ? (
            <div key={rule.id} className="lm-rule" data-edit="">
              <textarea
                rows={1}
                autoFocus
                maxLength={RULE_CHARS}
                aria-label="编辑规则"
                value={edit.text}
                onFocus={(event) => event.currentTarget.setSelectionRange(edit.text.length, edit.text.length)}
                onChange={(event) => setEdit({ id: rule.id, text: event.target.value.replace(/\n/g, ' ') })}
                onBlur={() => void save()}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) {
                    return
                  }
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void save()
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    editing.current = null
                    setEdit(null)
                  }
                }}
              />
              <button type="button" className="lm-rule-ok" onMouseDown={(event) => event.preventDefault()} onClick={() => void save()}>
                完成
              </button>
            </div>
          ) : (
            <div key={rule.id} className="lm-rule" data-look={look === rule.id ? '' : undefined}>
              <button type="button" className="lm-rule-text" onClick={() => write(rule)}>
                {rule.text}
              </button>
              <SavedMark seq={saved?.id === rule.id ? saved.seq : undefined} />
              <button type="button" className="lm-tool" aria-label={`编辑：${rule.text}`} title="编辑" onClick={() => write(rule)}>
                <LumaIcon name="pen" />
              </button>
              <button type="button" className="lm-tool" aria-label={`删除：${rule.text}`} title="删除" onClick={() => void drop(rule)}>
                <LumaIcon name="bin" />
              </button>
            </div>
          )
        )}
        <div className="lm-rule" data-add="">
          <LumaIcon name="plus" />
          <textarea
            ref={adding}
            rows={1}
            maxLength={RULE_CHARS}
            aria-label="添加规则"
            placeholder="添加规则"
            value={draft}
            onChange={(event) => setDraft(event.target.value.replace(/\n/g, ' '))}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void add(draft)
              }
            }}
          />
          {draft.trim() ? (
            <button type="button" className="lm-rule-ok" onClick={() => void add(draft)}>
              添加
            </button>
          ) : null}
        </div>
      </div>
      {book.rules.length === 0 ? (
        <div className="lm-rule-tries">
          {TRIES.map((words) => (
            <button key={words} type="button" onClick={() => void add(words)}>
              {words}
            </button>
          ))}
        </div>
      ) : null}
      <h3 className="lm-panel-subh">所有 Bot 的通用规则</h3>
      <div className="lm-bot-card">
        {ALWAYS_KEPT[book.reach].map((words) => (
          <div key={words} className="lm-rule lm-rule-all">
            <LumaIcon name="lock" />
            <p>{words}</p>
          </div>
        ))}
      </div>
    </>
  )
}
