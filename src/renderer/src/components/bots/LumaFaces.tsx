import { useLayoutEffect, useRef } from 'react'
import { PICKABLE_BOT_MASCOT_IDS, type BotMascotId } from '../../../../shared/bot-avatar'
import { BOT_MASCOT_URLS } from './bot-mascots'
import type { NewBotPicture } from './use-new-bot-picture'

const FACE_NAMES: Record<BotMascotId, string> = {
  A1: '虎鲸',
  B1: '鲨鱼',
  D1: '白鲸',
  E1: '水獭',
  F1: '蝠鲼',
  G1: '章鱼',
  H1: '海豚',
  H2: '海豹',
  I1: '海龟',
  J1: '螃蟹',
  K2: '海星',
  L2: '海马',
  M1: '水母',
  N1: '鲸鲨',
  O1: '小丑鱼',
  P3: '海象',
  Q1: '锤头鲨',
  R3: '独角鲸',
  S2: '企鹅',
  T1: '海兔'
}

/** The new bot's mascots as a horizontal cast; the chosen one is centred. */
export function LumaFaces({
  picture,
  disabled
}: {
  picture: NewBotPicture
  disabled: boolean
}): React.JSX.Element {
  const list = useRef<HTMLDivElement>(null)
  const selected = picture.value.kind === 'mascot' ? picture.value.index : -1
  useLayoutEffect(() => {
    const root = list.current
    const face = root?.querySelector<HTMLElement>('[aria-checked=true]')
    if (root && face) {
      root.scrollLeft = face.offsetLeft + (face.offsetWidth - root.clientWidth) / 2
    }
  }, [selected])
  const step = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const move = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!move || disabled) {
      return
    }
    event.preventDefault()
    const count = PICKABLE_BOT_MASCOT_IDS.length
    const index = (Math.max(selected, 0) + move + count) % count
    picture.onChange({ kind: 'mascot', index })
    list.current
      ?.querySelectorAll<HTMLElement>('[role=radio]')
      [index]?.focus({ preventScroll: true })
  }
  return (
    <div
      ref={list}
      className="luma-faces"
      role="radiogroup"
      aria-label="选择伙伴头像"
      onKeyDown={step}
      onWheel={(event) => {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
          event.currentTarget.scrollLeft += event.deltaY
        }
      }}
    >
      {PICKABLE_BOT_MASCOT_IDS.map((id, index) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={index === selected}
          tabIndex={index === Math.max(selected, 0) ? 0 : -1}
          disabled={disabled}
          onClick={() => picture.onChange({ kind: 'mascot', index })}
        >
          <img src={BOT_MASCOT_URLS[id]} draggable={false} alt="" />
          <span>{FACE_NAMES[id]}</span>
        </button>
      ))}
    </div>
  )
}
