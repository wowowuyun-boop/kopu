// 它在干嘛：输入框左上角那块小牌子，和告诉顶上的头像「正在说」。
import { useEffect, useRef, useState } from 'react'
import { useNativeChatElapsedSeconds } from '@/components/native-chat/conversation/turns/use-native-chat-elapsed-seconds'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { CubEyes } from '../cub/CubEyes'
import type { LumaPic } from '../cub/use-faces'
import { LumaIcon } from '../icons'
import { heardFrom } from '../state/talking'
import { useHeldWords } from './LumaJobCard'
import { tookWords, type PlanPlace } from './step-words'
import { LONG_SECONDS } from './took-rows'

/** How much the running turn has said. */
export function spokenSoFar(messages: readonly NativeChatMessage[]): number {
  let said = 0
  for (let at = messages.length - 1; at >= 0 && messages[at]!.role !== 'user'; at -= 1) {
    for (const block of messages[at]!.role === 'assistant' ? messages[at]!.blocks : []) {
      said += block.type === 'text' ? block.text.length : 0
    }
  }
  return said
}

/** Lets the picture on top nod along while words keep coming. */
export function useTellTalking(botId: string, said: number): void {
  const before = useRef(said)
  useEffect(() => {
    if (said > before.current) {
      heardFrom(botId)
    }
    before.current = said
  }, [botId, said])
}

/** What was answered at once never says it was busy, and what says so stays long enough to be read. */
const LATE_MS = 380
const LEAST_MS = 700

function useSteady(on: boolean): boolean {
  const [shown, setShown] = useState(false)
  const since = useRef(0)
  useEffect(() => {
    if (on === shown) {
      return
    }
    const timer = window.setTimeout(
      () => {
        since.current = Date.now()
        setShown(on)
      },
      on ? LATE_MS : Math.max(0, since.current + LEAST_MS - Date.now())
    )
    return () => window.clearTimeout(timer)
  }, [on, shown])
  return shown
}

type DoingMore = {
  /** When the work at hand began, by this computer's clock; null shows no time. */
  since: number | null
  plan: PlanPlace | null
  open: boolean
  /** Shows or folds what was done so far; null while there is nothing to show. */
  onToggle: (() => void) | null
}

/** What it is doing now, with its own eyes, at the box's upper left; null: nothing. The button that stops it is the
 *  send button, while the box is empty. */
export function Doing({ words, pic, ...more }: { words: string | null; pic: LumaPic } & DoingMore): React.JSX.Element | null {
  const shown = useSteady(words !== null)
  const last = useRef('')
  last.current = words ?? last.current
  return shown ? <DoingNow words={last.current} pic={pic} {...more} /> : null
}

const AT_ONCE = new Set(['正在停止', '待确认'])

function DoingNow({ words, pic, since, plan, open, onToggle }: { words: string; pic: LumaPic } & DoingMore): React.JSX.Element {
  const shown = useHeldWords(words, AT_ONCE.has(words))
  return (
    <>
      {/* Read out only when the state itself changes, not at each step. */}
      <span className="lm-sr-only" role="status">
        {AT_ONCE.has(words) ? words : '正在处理'}
      </span>
      <button type="button" className="lm-doing" disabled={!onToggle} aria-expanded={onToggle ? open : undefined} onClick={() => onToggle?.()}>
        <CubEyes pic={pic} mood={words === '待确认' ? 'listen' : words.startsWith('正在回复') ? 'speak' : /^正在(?:生成|处理|写入|编写)/.test(words) ? 'work' : 'think'} />
        <b key={shown}>{shown}</b>
        {plan ? <span>第 {plan.at}/{plan.total} 项</span> : null}
        {since === null ? null : <Took since={since} />}
        {onToggle ? <LumaIcon name="down" /> : null}
      </button>
    </>
  )
}

/** Counts by itself, so nothing around it is drawn again each second. */
function Took({ since }: { since: number }): React.JSX.Element | null {
  const seconds = useNativeChatElapsedSeconds(since, true)
  return seconds > LONG_SECONDS ? <time aria-hidden>{tookWords(seconds)}</time> : null
}
