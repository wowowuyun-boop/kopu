// 弹簧。时长和曲线照「弹-定稿」里的数值算出来，不另外调。
import { calm } from '../state/look'

const STEP = 1 / 240
const cache = new Map<string, { easing: string; duration: number }>()

/** A spring from 0 to 1, as a CSS easing with the time it takes to settle. `speed`: how fast it starts, for one
 *  that is knocked from rest and comes back (then it goes from 0 to 0, and `easing` holds the shape). */
export function spring(stiff: number, drag: number): { easing: string; duration: number } {
  const key = `${stiff}:${drag}`
  const known = cache.get(key)
  if (known) {
    return known
  }
  const points: number[] = [0]
  let [x, v] = [0, 0]
  while (points.length < 480) {
    v += (stiff * (1 - x) - drag * v) * STEP
    x += v * STEP
    points.push(x)
    if (Math.abs(1 - x) < 0.002 && Math.abs(v) < 0.02) {
      break
    }
  }
  const few = points.filter((_, index) => index % 4 === 0 || index === points.length - 1)
  few[few.length - 1] = 1
  const made = { easing: `linear(${few.map((point) => point.toFixed(3)).join(', ')})`, duration: points.length * STEP * 1000 }
  cache.set(key, made)
  return made
}

const play = (element: Element, from: string, stiff: number, drag: number): void => {
  if (!calm()) {
    element.animate([{ transform: from }, { transform: 'none' }], spring(stiff, drag))
  }
}

/** The owner's words leave the send button and land as their bubble. */
export function flyFrom(button: Element | null, bubble: Element): void {
  if (!button) {
    return
  }
  const [from, to] = [button.getBoundingClientRect(), bubble.getBoundingClientRect()]
  const [dx, dy] = [from.left + from.width / 2 - to.right, from.top + from.height / 2 - to.bottom]
  play(bubble, `translate(${dx}px, ${dy}px) scale(0.3, 0.45)`, 210, 20)
}

/** An answer comes in from the Bot's side, a short way, to where it will stay. */
export function fadeIn(element: Element): void {
  if (!calm()) {
    element.animate([{ opacity: 0, transform: 'translateX(-22px)' }, { opacity: 1, transform: 'none' }], {
      duration: 260,
      easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'
    })
  }
}

/** A picture's small nod as it hands something over or takes it. */
export function hopUp(element: Element | null): void {
  if (element && !calm()) {
    element.animate(
      [{ transform: 'none' }, { transform: 'translateY(-4px)', easing: 'ease-in' }, { transform: 'none' }],
      { duration: 420, easing: 'ease-out' }
    )
  }
}

/** The box dips as something is sent from it. */
export function dip(box: Element | null): void {
  if (!box || calm()) {
    return
  }
  const frames: Keyframe[] = []
  let [x, v] = [0, 190]
  let steps = 0
  while (steps < 240 && (steps < 8 || Math.abs(x) > 0.05 || Math.abs(v) > 2)) {
    v += (-420 * x - 17 * v) * STEP
    x += v * STEP
    steps += 1
    if (steps % 4 === 0) {
      frames.push({ transform: `translateY(${x.toFixed(2)}px) scale(${(1 - x * 0.0016).toFixed(4)}, ${(1 - x * 0.006).toFixed(4)})` })
    }
  }
  box.animate([{ transform: 'none' }, ...frames, { transform: 'none' }], { duration: steps * STEP * 1000 })
}
