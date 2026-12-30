// 平滑光标：藏掉系统那根，自己画一根，字的位置一动就滑过去。换行、点别处、滚动时直接到位，不斜着飞。
import { useEffect, useRef } from 'react'
import { calm, useLumaLook } from '../state/look'

type Spot = { left: number; top: number; height: number }

const FIELDS = '[data-native-chat-prompt-editor], textarea'

function inEditor(): Spot | null {
  const selection = getSelection()
  if (!selection?.isCollapsed || selection.rangeCount === 0) {
    return null
  }
  const range = selection.getRangeAt(0)
  const { startContainer: node, startOffset: at } = range
  const own = [...range.getClientRects()].at(-1)
  if (own && own.height > 0) {
    return own
  }
  // Between two whole things, or in an empty line, a range has no box of its own.
  const before = node.childNodes[at - 1]
  if (before) {
    const beside = document.createRange()
    beside.selectNode(before)
    const box = beside.getBoundingClientRect()
    if (box.height > 0) {
      return { left: box.right, top: box.top, height: box.height }
    }
  }
  const line = node instanceof HTMLElement ? (node.closest('p') ?? node.querySelector('p') ?? node) : node.parentElement
  if (!line) {
    return null
  }
  const box = line.getBoundingClientRect()
  const height = Number.parseFloat(getComputedStyle(line).lineHeight) || box.height
  return { left: box.left, top: box.top, height }
}

const COPIED = ['font', 'letterSpacing', 'padding', 'textIndent', 'wordSpacing', 'tabSize'] as const
let mirror: HTMLDivElement | null = null

function inArea(area: HTMLTextAreaElement): Spot | null {
  if (area.selectionStart !== area.selectionEnd) {
    return null
  }
  mirror ??= document.body.appendChild(document.createElement('div'))
  const style = getComputedStyle(area)
  for (const name of COPIED) {
    mirror.style[name] = style[name]
  }
  mirror.style.cssText += `;position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;box-sizing:border-box;white-space:pre-wrap;overflow-wrap:break-word;width:${area.clientWidth}px`
  const mark = document.createElement('span')
  mark.textContent = '\u200b'
  mirror.replaceChildren(area.value.slice(0, area.selectionStart), mark, area.value.slice(area.selectionStart) || ' ')
  const box = area.getBoundingClientRect()
  const at = mark.getBoundingClientRect()
  return { left: box.left + at.left, top: box.top + at.top - area.scrollTop, height: at.height }
}

export function LumaCaret(): React.JSX.Element | null {
  const { glide } = useLumaLook()
  const own = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const line = own.current
    const dock = line?.parentElement
    if (!glide || !line || !dock || calm()) {
      return
    }
    let top: number | null = null
    let field: Element | null = null
    let frame = 0
    const hide = (): void => {
      line.removeAttribute('data-on')
      dock.removeAttribute('data-own-caret')
      top = null
    }
    const place = (): void => {
      frame = 0
      const active = document.activeElement
      const typed = active?.matches(FIELDS) && dock.contains(active) && document.hasFocus() ? active : null
      const spot = typed instanceof HTMLTextAreaElement ? inArea(typed) : typed ? inEditor() : null
      if (!typed || !spot) {
        hide()
        return
      }
      const size = Number.parseFloat(getComputedStyle(typed).fontSize) * 1.25
      const base = dock.getBoundingClientRect()
      const seen = typed.getBoundingClientRect()
      const y = spot.top + (spot.height - size) / 2
      if (y + size < seen.top || y > seen.bottom) {
        hide()
        return
      }
      const next = y - base.top
      const jump = top === null || typed !== field || Math.abs(next - top) > 2
      line.style.height = `${size}px`
      line.style.transition = jump ? 'none' : ''
      line.style.transform = `translate(${Math.round(spot.left - base.left)}px, ${next}px)`
      if (jump) {
        line.getBoundingClientRect()
        line.style.transition = ''
      }
      top = next
      field = typed
      dock.setAttribute('data-own-caret', '')
      line.setAttribute('data-on', '')
      // Steady while typing; the blinking starts over half a second after the last move.
      line.getAnimations().forEach((animation) => {
        if (animation instanceof CSSAnimation) {
          animation.currentTime = 0
        }
      })
    }
    const soon = (): void => {
      frame ||= requestAnimationFrame(place)
    }
    const straight = (): void => {
      top = null
      soon()
    }
    const size = new ResizeObserver(straight)
    size.observe(dock)
    document.addEventListener('selectionchange', soon)
    dock.addEventListener('input', soon)
    dock.addEventListener('focusin', straight)
    dock.addEventListener('focusout', soon)
    dock.addEventListener('pointerdown', straight)
    dock.addEventListener('scroll', straight, true)
    window.addEventListener('focus', straight)
    window.addEventListener('blur', soon)
    soon()
    return () => {
      cancelAnimationFrame(frame)
      size.disconnect()
      document.removeEventListener('selectionchange', soon)
      dock.removeEventListener('input', soon)
      dock.removeEventListener('focusin', straight)
      dock.removeEventListener('focusout', soon)
      dock.removeEventListener('pointerdown', straight)
      dock.removeEventListener('scroll', straight, true)
      window.removeEventListener('focus', straight)
      window.removeEventListener('blur', soon)
      hide()
    }
  }, [glide])
  return glide ? <span ref={own} className="lm-caret" aria-hidden /> : null
}
