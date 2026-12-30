// 聊天停在哪儿：跟着最新的，往回看时不动，太长的回答从头看起。
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { restAt } from './long-words'

const NEAR_END = 80
const NEAR_START = 240
const HELD_MS = 400
/** A page still moving this long after the reader's hand is still moved by it. */
const HAND_MS = 1_000
const MOVING_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '])

/** The Bot's last words, while nothing comes after them. */
const lastSaid = (content: Element): HTMLElement | null =>
  [...content.querySelectorAll<HTMLElement>(':scope > .lm-turn:last-child > .lm-said > .lm-b')].at(-1) ?? null
/** Kept by its words: a message gets another id once it is saved. */
const marked = (said: Element | null): string => said?.textContent?.slice(0, 40) ?? ''

/** Stays at the newest line while the reader is there, and keeps their place when older lines arrive. An answer
 *  too tall to be seen whole is shown from its first line, until the reader has been to its end. */
export function useLumaScroll(hasOlder: boolean, loadOlder: () => void, chatKey: string) {
  const log = useRef<HTMLDivElement>(null)
  const col = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  const fromEnd = useRef(0)
  const top = useRef(0)
  const placed = useRef(-1)
  const ended = useRef('')
  const held = useRef(0)
  const hand = useRef(Number.NEGATIVE_INFINITY)
  const [away, setAway] = useState(false)

  useLayoutEffect(() => {
    atEnd.current = true
  }, [chatKey])

  useLayoutEffect(() => {
    const [box, content] = [log.current, col.current]
    if (!box || !content) {
      return
    }
    const settle = (): void => {
      // The reader unfolded something: it opens where it is.
      if (performance.now() < held.current) {
        fromEnd.current = box.scrollHeight - box.scrollTop
        return
      }
      if (atEnd.current) {
        const said = lastSaid(content)
        const shown = said && !said.matches('.lm-q') && marked(said) !== ended.current ? said : null
        box.scrollTop = restAt(
          box,
          shown && {
            top: shown.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop,
            height: shown.offsetHeight
          }
        )
        placed.current = box.scrollTop
      } else if (box.scrollTop < NEAR_START) {
        box.scrollTop = box.scrollHeight - fromEnd.current
      }
    }
    settle()
    const observer = new ResizeObserver(settle)
    observer.observe(content)
    observer.observe(box)
    const moved = (event: Event): void => {
      if (!(event instanceof KeyboardEvent) || MOVING_KEYS.has(event.key)) {
        hand.current = performance.now()
      }
    }
    // Keys go to the chat around it once something in it was pressed.
    const around = box.closest('.lm-chat') ?? box
    for (const kind of ['wheel', 'touchmove', 'pointerdown']) {
      box.addEventListener(kind, moved, { passive: true })
    }
    around.addEventListener('keydown', moved)
    return () => {
      observer.disconnect()
      for (const kind of ['wheel', 'touchmove', 'pointerdown']) {
        box.removeEventListener(kind, moved)
      }
      around.removeEventListener('keydown', moved)
    }
  }, [chatKey])

  const onScroll = useCallback(() => {
    const box = log.current
    if (!box) {
      return
    }
    fromEnd.current = box.scrollHeight - box.scrollTop
    const own = Math.abs(box.scrollTop - placed.current) < 2
    const left = fromEnd.current - box.clientHeight
    const byHand = !own && performance.now() - hand.current < HAND_MS
    if (byHand) {
      hand.current = performance.now()
    }
    // Only a move by the reader is one of leaving: a late picture or file also makes the end jump away, and the
    // browser shifts the page by itself as an answer comes in.
    if (left < NEAR_END) {
      atEnd.current = true
      if (!own && col.current) {
        ended.current = marked(lastSaid(col.current))
      }
    } else if (byHand && Math.abs(box.scrollTop - top.current) > 2) {
      atEnd.current = false
    }
    top.current = box.scrollTop
    setAway(left > box.clientHeight || (atEnd.current && left > NEAR_END))
    if (hasOlder && box.scrollTop < NEAR_START) {
      loadOlder()
    }
  }, [hasOlder, loadOlder])

  const toEnd = useCallback(() => {
    atEnd.current = true
    ended.current = col.current ? marked(lastSaid(col.current)) : ''
    log.current?.scrollTo({ top: log.current.scrollHeight })
  }, [])
  /** Before something in the chat opens or folds under the reader's hand. */
  const onClickCapture = useCallback((event: React.MouseEvent) => {
    if (event.target instanceof Element && event.target.closest('[data-unfold]')) {
      atEnd.current = false
      held.current = performance.now() + HELD_MS
    }
  }, [])
  const goTo = useCallback((element: Element) => {
    atEnd.current = false
    element.scrollIntoView({ block: 'center' })
  }, [])
  return { log, col, onScroll, onClickCapture, away, toEnd, goTo }
}
