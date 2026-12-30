// 鼠标靠近时，左栏的 Bot 眼睛朝它那边看一点。全部头像共用一个监听，一帧最多算一次。
/** How far the eyes go, as a share of the picture. */
const REACH = { x: 5, y: 3.6 }
/** Farther off than this many picture widths, it takes no notice. */
const NEAR = 1.5

/** Where to look for a mouse `dx`, `dy` from the middle of a picture this wide; null when it is not near. */
export function glance(dx: number, dy: number, size: number): { x: number; y: number } | null {
  const far = Math.hypot(dx, dy)
  if (size <= 0 || far > size * NEAR) {
    return null
  }
  // Right on top of it there is hardly a direction, so the eyes come back to the middle.
  const pull = Math.min(1, far / (size * 0.6)) / (far || 1)
  return { x: dx * pull * REACH.x, y: dy * pull * REACH.y }
}

const watched = new Set<HTMLElement>()
const looking = new Set<HTMLElement>()
let mouse: { x: number; y: number } | null = null
let frame = 0

function away(element: HTMLElement): void {
  if (looking.delete(element)) {
    element.style.removeProperty('--look-x')
    element.style.removeProperty('--look-y')
  }
}

function look(): void {
  frame = 0
  const at = matchMedia('(prefers-reduced-motion: reduce)').matches ? null : mouse
  // Every place is read before anything is written, so the page is laid out once.
  const seen = [...watched].map((element) => {
    if (!at) {
      return { element, to: null }
    }
    const box = element.getBoundingClientRect()
    return { element, to: glance(at.x - box.left - box.width / 2, at.y - box.top - box.height / 2, box.width) }
  })
  for (const { element, to } of seen) {
    if (to) {
      looking.add(element)
      element.style.setProperty('--look-x', `${to.x.toFixed(1)}%`)
      element.style.setProperty('--look-y', `${to.y.toFixed(1)}%`)
    } else {
      away(element)
    }
  }
}

function soon(): void {
  frame ||= requestAnimationFrame(look)
}
function moved(event: PointerEvent): void {
  mouse = event.pointerType === 'touch' ? null : { x: event.clientX, y: event.clientY }
  soon()
}
function left(): void {
  mouse = null
  soon()
}

/** Has this picture's eyes follow the mouse until the returned call. */
export function followMouse(element: HTMLElement): () => void {
  if (watched.size === 0) {
    window.addEventListener('pointermove', moved, { passive: true })
    document.documentElement.addEventListener('pointerleave', left)
  }
  watched.add(element)
  return () => {
    watched.delete(element)
    away(element)
    if (watched.size === 0) {
      window.removeEventListener('pointermove', moved)
      document.documentElement.removeEventListener('pointerleave', left)
      cancelAnimationFrame(frame)
      frame = 0
      mouse = null
    }
  }
}
