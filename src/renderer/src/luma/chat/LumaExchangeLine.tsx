// 问别的 Bot：两个小头像互相递气泡，问完收成「问过全能王了 ›」。照 design/问话动画/ask.html 做的，时长一样。
import { useEffect, useId, useRef, useState } from 'react'
import { useBots } from '@/lib/bot-catalog'
import type { Bot } from '../../../../shared/bot-types'
import { TOLD } from '../../../../shared/luma/bot-mail'
import type { LumaExchange } from '../../../../shared/luma/views'
import { LumaPicture } from '../bots/LumaAvatar'
import { eyesOn } from '../cub/cub-light'
import { usePicColor } from '../cub/BloubCub'
import { useLumaPic, type AvatarBot } from '../cub/use-faces'
import { LumaIcon } from '../icons'
import { hopUp } from '../motion/spring'
import { calm } from '../state/look'
import { LumaLetters } from './LumaLetters'

/** Asked this lately, the line is still worth playing from its start; anything older is simply there. */
const JUST_NOW_MS = 12_000
/** From the sample: the line opens, a bubble crosses, and after the way back the two draw together. */
const OPENS_MS = 650
const CROSSES_MS = 850

type Phase = 'going' | 'waiting' | 'back' | 'done'
const over = ({ state }: LumaExchange): boolean => state === 'answered' || state === 'silent'

/** Follows what really happens: the way back starts when the answer is there, however long that took, and never
 *  before the question has arrived. */
function usePhase(exchange: LumaExchange): Phase {
  const [phase, setPhase] = useState<Phase>(() =>
    over(exchange) ? 'done' : calm() || Date.now() - exchange.at > JUST_NOW_MS ? 'waiting' : 'going'
  )
  const ended = over(exchange)
  const answered = exchange.state === 'answered'
  useEffect(() => {
    const next: Phase | null =
      phase === 'going' ? 'waiting' : phase === 'back' ? 'done' : phase === 'waiting' && ended ? (answered && !calm() ? 'back' : 'done') : null
    if (!next) {
      return
    }
    const timer = window.setTimeout(() => setPhase(next), phase === 'going' ? OPENS_MS + CROSSES_MS : phase === 'back' ? CROSSES_MS + 150 : 0)
    return () => window.clearTimeout(timer)
  }, [phase, ended, answered])
  return phase
}

const NOBODY: AvatarBot = { id: '', hostId: 'local', name: '', avatar: null, avatarColor: null, avatarOutfit: null } as unknown as Bot


function words({ who, state, question }: LumaExchange, phase: Phase): string {
  if (question.startsWith(TOLD)) {
    return phase === 'going' ? `正在转交给${who}` : phase !== 'done' ? `${who}正在处理` : state === 'silent' ? `已转交给${who}，未回复` : `已转交给${who}`
  }
  return phase === 'going'
    ? `正在询问${who}`
    : phase === 'done'
      ? state === 'silent' ? `已询问${who}，未回复` : `已询问${who}`
      : `${who}正在查询记录`
}

export function LumaExchangeLine({ exchange, bot }: { exchange: LumaExchange; bot: Bot | null }): React.JSX.Element {
  const phase = usePhase(exchange)
  const [open, setOpen] = useState(false)
  const id = useId()
  const other = useBots().find((entry) => entry.id === exchange.botId) ?? null
  const mine = useLumaPic(bot ?? NOBODY)
  const theirs = useLumaPic(other ?? NOBODY)
  const myColor=usePicColor(mine)
  const theirColor=usePicColor(theirs)
  const asker = useRef<HTMLSpanElement>(null)
  const asked = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const [from, to] = phase === 'going' ? [asker, asked] : phase === 'back' ? [asked, asker] : []
    if (!from || !to) {
      return
    }
    const starts = phase === 'going' ? OPENS_MS : 0
    const timers = [
      window.setTimeout(() => hopUp(from.current), Math.max(0, starts - 150)),
      window.setTimeout(() => hopUp(to.current), starts + CROSSES_MS - 50)
    ]
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [phase])
  const said = words(exchange, phase)
  const done = phase === 'done'
  return (
    <div className="lm-exchange" data-phase={phase} data-fresh={phase === 'going' ? '' : undefined}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        title={open ? '收起' : '查看提问'}
        onClick={() => setOpen(!open)}
      >
        <span ref={asker} className="lm-exchange-face" aria-hidden>
          <LumaPicture pic={mine} size={26} flat mood={phase==='going'?'speak':phase==='back'||phase==='waiting'?'listen':'idle'} still={done} />
        </span>
        <span className="lm-exchange-way" aria-hidden>
          {phase === 'going' || phase === 'back' ? (
            (() => {
              const bubble = phase === 'back' ? theirColor : myColor
              return (
                <svg key={phase} data-back={phase === 'back' ? '' : undefined} viewBox="0 0 36 27">
                  <path
                    d="M7 1H29Q35 1 35 7V15Q35 21 29 21H15L9 26V21H7Q1 21 1 15V7Q1 1 7 1Z"
                    fill={bubble}
                  />
                  <g fill={eyesOn(bubble)}>
                    {[11, 18, 25].map((x) => (
                      <circle key={x} cx={x} cy="11" r="2.2" />
                    ))}
                  </g>
                </svg>
              )
            })()
          ) : null}
        </span>
        <span ref={asked} className="lm-exchange-face" aria-hidden>
          <LumaPicture pic={theirs} size={26} flat mood={phase==='going'?'listen':phase==='waiting'?'work':phase==='back'?'speak':'idle'} still={done} />
        </span>
        <span key={said} className="lm-exchange-words" role="status">
          {said}
        </span>
        {done ? <LumaIcon name="right" /> : null}
      </button>
      <div id={id} className="lm-exchange-box" data-open={open ? '' : undefined} inert={!open}>
        <div>
          <LumaLetters
            id={exchange.id}
            title={`问${exchange.who}`}
            letters={[
              { who: `${bot?.name ?? '我'}问`, text: exchange.question },
              { who: `${exchange.who}答`, text: exchange.answer ?? (exchange.state === 'silent' ? '未回复。' : '等待回复。') }
            ]}
          />
        </div>
      </div>
    </div>
  )
}
