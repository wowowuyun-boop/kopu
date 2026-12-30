// 收起后聊天右上角的「动态」胶囊按钮：三种状态（平时 / 新文件短句 3 秒→蓝点 / 黄色等你决定）。
import { useEffect, useLayoutEffect, useRef } from 'react'
import { calm } from '../state/look'
import type { TodayPillVisual } from './today-pill'

export function LumaTodayPill({
  visual,
  popSeq,
  onClick
}: {
  visual: TodayPillVisual
  popSeq: number
  onClick: () => void
}): React.JSX.Element {
  const btnRef = useRef<HTMLButtonElement>(null)
  const prevWidthRef = useRef<number | null>(null)
  const widthAnimRef = useRef<Animation | null>(null)
  const popAnimRef = useRef<Animation | null>(null)
  const lastPopRef = useRef(popSeq)

  // Smoothly animate pill width when text changes (e.g., 动态 <-> 表格做好了 <-> 等你决定), unless reduced motion.
  useLayoutEffect(() => {
    const el = btnRef.current
    if (!el) return
    let from = prevWidthRef.current
    if (widthAnimRef.current && widthAnimRef.current.playState === 'running') {
      from = el.getBoundingClientRect().width
      widthAnimRef.current.cancel()
      widthAnimRef.current = null
    }
    const to = el.offsetWidth
    prevWidthRef.current = to
    if (from !== null && Math.abs(from - to) > 0.5 && !calm() && typeof el.animate === 'function') {
      const anim = el.animate([{ width: `${from}px` }, { width: `${to}px` }], {
        duration: 320,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'
      })
      widthAnimRef.current = anim
      anim.onfinish = () => {
        if (widthAnimRef.current === anim) widthAnimRef.current = null
      }
    }
  }, [visual.text, visual.showDot, visual.state])

  // Gentle spring pop when a brand-new notification arrives (skipped under reduced motion).
  useEffect(() => {
    if (popSeq === lastPopRef.current) return
    lastPopRef.current = popSeq
    const el = btnRef.current
    if (!el || calm() || typeof el.animate !== 'function') return
    popAnimRef.current?.cancel()
    popAnimRef.current = el.animate([{ transform: 'scale(0.92)' }, { transform: 'scale(1)' }], {
      duration: 420,
      easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)'
    })
  }, [popSeq])

  useEffect(
    () => () => {
      widthAnimRef.current?.cancel()
      popAnimRef.current?.cancel()
    },
    []
  )

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="lm-today-pill"
        data-s={visual.state}
        aria-expanded="false"
        aria-label={visual.ariaLabel}
        title={visual.ariaLabel}
        onClick={onClick}
      >
        <svg
          className="lm-today-pill-ico"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="2.5" y="3.5" width="15" height="13" rx="3" />
          <path d="M12.5 3.5v13" />
        </svg>
        <span className="lm-today-pill-text">{visual.text}</span>
        {visual.showDot ? <i className="lm-today-pill-dot" aria-hidden="true" /> : null}
      </button>
      <span className="lm-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {visual.state === 'wait' || visual.isPhrase ? visual.ariaLabel : ''}
      </span>
    </>
  )
}
