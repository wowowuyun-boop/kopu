// 资料栏「技能」页：这个 Bot 自己学会的做法。开关在外面，点开看怎么做，删除收在里面。
import { useState } from 'react'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import type { Bot } from '../../../../shared/bot-types'
import type { LumaBook, LumaSkill } from '../../../../shared/luma/book'
import { changeBook } from '../backend/book-calls'
import { Fold } from '../chat/cards/CardShell'
import { LumaIcon } from '../icons'
import { lumaError } from './bot-actions'
import './book.css'

const learnedOn = (at: number): string => {
  const day = new Date(at)
  return `${day.getMonth() + 1}月${day.getDate()}日添加`
}

export function BotSkills({
  bot,
  book,
  look,
  onAskingChange
}: {
  bot: Bot
  book: LumaBook
  /** The one to show first, come from its line in the chat. */
  look: string | null
  onAskingChange?: (asking: boolean) => void
}): React.JSX.Element {
  const confirm = useConfirmationDialog()
  const [open, setOpen] = useState<string | null>(look)
  /** What was just pressed, shown at once and until it is saved. */
  const [turning, setTurning] = useState<{ id: string; on: boolean } | null>(null)
  const skills = book.skills.filter(({ gone }) => !gone)

  const turn = async ({ id, on }: LumaSkill): Promise<void> => {
    setTurning({ id, on: !on })
    try {
      await changeBook({ do: 'skill-on', botId: bot.id, id, on: !on })
    } catch (error) {
      lumaError(error)
    } finally {
      setTurning(null)
    }
  }
  const drop = async ({ id, name }: LumaSkill): Promise<void> => {
    onAskingChange?.(true)
    const sure = await confirm({
      title: '删除这个技能？',
      description: `${bot.name}将删除「${name}」。`,
      confirmLabel: '删除',
      confirmVariant: 'destructive'
    })
    onAskingChange?.(false)
    if (sure) {
      await changeBook({ do: 'skill-drop', botId: bot.id, id, how: 'deleted' }).catch(lumaError)
    }
  }

  if (skills.length === 0) {
    return <p className="lm-panel-hint">暂无技能。执行任务时会自动学习技能。</p>
  }
  return (
    <>
      <p className="lm-panel-hint">技能来自已执行的任务，可随时停用。</p>
      <div className="lm-bot-card">
        {skills.map((skill) => {
          const on = turning?.id === skill.id ? turning.on : skill.on
          const shown = open === skill.id
          return (
            <div key={skill.id} className="lm-skill" data-off={on ? undefined : ''} data-look={look === skill.id ? '' : undefined}>
              <div className="lm-skill-top">
                <button type="button" className="lm-skill-open" aria-expanded={shown} onClick={() => setOpen(shown ? null : skill.id)}>
                  <span>
                    <b>
                      {skill.name}
                      <LumaIcon name="right" />
                    </b>
                    <small>{skill.when}</small>
                  </span>
                </button>
                <button
                  type="button"
                  className="lm-switch-button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`使用「${skill.name}」`}
                  disabled={turning !== null}
                  onClick={() => void turn(skill)}
                >
                  <span className="lm-switch" />
                </button>
              </div>
              <Fold on={shown}>
                <div className="lm-skill-in">
                  <ul>
                    {skill.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ul>
                  <div className="lm-skill-foot">
                    <small>{learnedOn(skill.at)}</small>
                    <button type="button" onClick={() => void drop(skill)}>
                      删除
                    </button>
                  </div>
                </div>
              </Fold>
            </div>
          )
        })}
      </div>
    </>
  )
}
