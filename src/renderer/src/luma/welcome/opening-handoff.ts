// 开场和第一页的交接：动画停在窗口上以后，等第一页的 Bot 真的画出来（data-welcome-bot，first-run/BotView.tsx），
// 再告诉主进程可以把真窗口亮出来了。
import { OPENING_LIMITS, type OpeningEnd, type OpeningPage } from '../../../../shared/luma/opening'
import { isLumaDark } from '../state/look'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const visible = (element: Element): DOMRect | null => {
  const rect = element.getBoundingClientRect()
  return rect.width > 8 && rect.height > 8 ? rect : null
}
function findBot(): DOMRect | null {
  const marked = document.querySelector('[data-welcome-bot]')
  return marked && visible(marked)
}
/** The first background behind it that is not clear. */
function paperBehind(rect: DOMRect | null): string {
  const at = rect
    ? document.elementsFromPoint(rect.x + rect.width / 2, Math.max(1, rect.y - 12))
    : [document.querySelector('.lm-app') ?? document.body, document.body]
  for (const element of at) {
    const { backgroundColor } = getComputedStyle(element)
    if (backgroundColor.startsWith('rgb(')) {
      return backgroundColor
    }
  }
  return ''
}

/** Waits until the Bot stands still at one place. The window is still hidden, so nothing here may wait for a frame. */
export async function readPage(until = Date.now() + OPENING_LIMITS.page - 200): Promise<OpeningPage> {
  let before = ''
  for (;;) {
    const rect = findBot()
    const now = rect ? [rect.x, rect.y, rect.width].map(Math.round).join() : ''
    if ((now && now === before) || Date.now() > until) {
      return {
        bot: rect && { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        paper: paperBehind(rect)
      }
    }
    before = now
    await wait(40)
  }
}

let playing: Promise<OpeningEnd> | null = null
let waiting = 0

/** `then` is called once, never before the opening is over or its card is up. What comes back takes that back: with
 *  nobody left waiting for it, the opening goes away. */
export function showOpening(then: () => void, again = false): () => void {
  let mine = true
  waiting++
  playing ??= Promise.race([
    Promise.resolve()
      .then(() => window.api.lumaOpening.play(again, isLumaDark()))
      .catch((): OpeningEnd => 'over'),
    // The main process keeps to its own limits; this is for when it does not answer at all.
    wait(OPENING_LIMITS.load + OPENING_LIMITS.whole + 3000).then((): OpeningEnd => 'over')
  ])
  const run = playing
  const settle = (): boolean => {
    const was = mine
    mine = false
    if (was) {
      waiting--
    }
    return was
  }
  void run.then(async () => {
    if (playing === run) {
      playing = null
    }
    if (!settle()) {
      return
    }
    then()
    try {
      if (!again) {
        await window.api.lumaOpening.land(await readPage())
      } else {
        // It goes back to the page it was asked for on: that only has to be drawn.
        await wait(60)
        await window.api.lumaOpening.land({ bot: null, paper: paperBehind(null) })
      }
    } catch {
      stopOpening()
    }
  })
  return () => {
    // Taken away and put back in one go, as React does while developing, keeps it.
    if (settle()) {
      setTimeout(() => {
        if (waiting === 0 && playing === run) {
          playing = null
          stopOpening()
        }
      }, 0)
    }
  }
}

const stopOpening = (): void => void window.api.lumaOpening?.stop().catch(() => {})
