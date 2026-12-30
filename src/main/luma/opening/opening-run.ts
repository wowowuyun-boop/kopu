// 一次开场从头到尾：什么时候算完、什么时候收、主窗口什么时候出来。
// 不管哪一步出错或卡住，都会走到「开场窗口没了、主窗口出来了」，而且只回话一次。
import {
  OPENING_LIMITS,
  type OpeningEnd,
  type OpeningPage,
  type OpeningSaid,
  type OpeningTarget
} from '../../../shared/luma/opening'

export type OpeningWindows = {
  /** Shows them and lets them play. */
  start: () => void
  target: (target: OpeningTarget) => void
  /** Fades out what is there. */
  leave: () => void
  destroy: () => void
}
export type OpeningHost = {
  /** Why there is nothing to show here, or null. */
  whyNot: () => Promise<string | null>
  /** Takes the picture of the desktop and has the windows ready, still hidden. */
  open: (said: (what: OpeningSaid) => void) => Promise<OpeningWindows>
  /** The main window may come up. Called at least once however it goes; more than once does nothing. */
  reveal: () => void
  target: (page: OpeningPage) => OpeningTarget
  focus: () => void
  /** Only ever a short word of ours, never anything from the screen. */
  note: (word: string) => void
}

const FADE = 220
const NO_PAGE: OpeningPage = { bot: null, paper: '' }

export class OpeningRun {
  private windows: OpeningWindows | null = null
  private playing: Promise<OpeningEnd> | null = null
  private answer: ((end: OpeningEnd) => void) | null = null
  private page: ((page: OpeningPage) => void) | null = null
  private finished: (() => void) | null = null
  private readonly timers = new Set<NodeJS.Timeout>()
  /** `play`: the film. `land`: the card turns into the window, and nothing may cut that short but `stop`. */
  private stage: 'idle' | 'load' | 'play' | 'land' = 'idle'

  constructor(private readonly host: OpeningHost) {}

  get busy(): boolean {
    return this.stage !== 'idle'
  }

  play(): Promise<OpeningEnd> {
    this.playing ??= this.begin()
    return this.playing
  }

  /** What the page behind it looks like. Early, late or twice, it does no harm. */
  async land(page: OpeningPage): Promise<void> {
    this.page?.(page)
  }

  stop(why = 'stopped'): void {
    if (this.stage !== 'idle') {
      this.end(why)
      this.clear()
    }
  }

  private begin(): Promise<OpeningEnd> {
    const answered = new Promise<OpeningEnd>((resolve) => {
      this.answer = resolve
    })
    this.stage = 'load'
    const run = {}
    this.run = run
    this.after(OPENING_LIMITS.load, () => this.end('slow start'))
    void this.load(run).catch(() => this.run === run && this.end('could not open'))
    return answered
  }
  private run: object | null = null

  private async load(run: object): Promise<void> {
    const why = await this.host.whyNot()
    if (this.run !== run || this.stage !== 'load') {
      return
    }
    if (why !== null) {
      this.end(why)
      return
    }
    const windows = await this.host.open((what) => this.run === run && this.hear(what))
    if (this.run !== run || this.stage !== 'load') {
      // It took too long and the main window is there already.
      quietly(windows.destroy)
      return
    }
    this.windows = windows
    this.stage = 'play'
    this.dropTimers()
    this.after(OPENING_LIMITS.whole, () => {
      this.end('ran over')
      this.clear()
    })
    windows.start()
  }

  private hear(what: OpeningSaid): void {
    if (what === 'up' && this.stage === 'play') {
      void this.turnIntoWindow()
    } else if (what === 'gone') {
      this.finished?.()
    } else if (what === 'skip' || what === 'weak' || what === 'broken') {
      this.end(what)
    }
  }

  /** The card is up: the first page gets ready behind it, then the film fades off the window. */
  private async turnIntoWindow(): Promise<void> {
    const run = this.run
    this.stage = 'land'
    const page = this.nextPage()
    this.say('landed')
    const shown = await page
    if (this.run !== run || this.stage !== 'land') {
      return
    }
    try {
      this.host.reveal()
      const over = new Promise<void>((resolve) => {
        this.finished = resolve
      })
      this.after(OPENING_LIMITS.land, () => this.finished?.())
      this.windows?.target(this.host.target(shown))
      await over
    } catch {
      this.host.note('could not land')
    }
    if (this.run === run) {
      this.clear()
    }
  }

  /** Nothing more to see: the film goes at once, and the main window comes as soon as its page is there. */
  private end(why: string): void {
    if (this.stage === 'idle' || this.stage === 'land') {
      // While it turns into the window only `clear` takes it away.
      return
    }
    this.host.note(why)
    const run = this.run
    const played = this.stage === 'play'
    this.stage = 'land'
    this.dropTimers()
    const page = this.nextPage()
    this.say('over')
    const { windows } = this
    this.windows = null
    if (windows && played) {
      quietly(windows.leave)
      // On its own timer: whatever happens to the rest, these windows go.
      setTimeout(() => quietly(windows.destroy), FADE)
    } else if (windows) {
      quietly(windows.destroy)
    }
    void page.then(() => {
      if (this.run === run) {
        this.clear()
      }
    })
  }

  private clear(): void {
    this.dropTimers()
    this.say('over')
    const { windows } = this
    this.windows = null
    this.page = null
    this.finished = null
    this.stage = 'idle'
    this.playing = null
    this.run = null
    // The main window first, so there is no moment with neither.
    quietly(this.host.reveal)
    if (windows) {
      quietly(windows.destroy)
    }
    quietly(this.host.focus)
  }

  private say(end: OpeningEnd): void {
    const { answer } = this
    this.answer = null
    answer?.(end)
  }
  private nextPage(): Promise<OpeningPage> {
    return new Promise((resolve) => {
      this.page = resolve
      this.after(OPENING_LIMITS.page, () => resolve(NO_PAGE))
    })
  }
  private after(ms: number, then: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      then()
    }, ms)
    this.timers.add(timer)
  }
  private dropTimers(): void {
    this.timers.forEach(clearTimeout)
    this.timers.clear()
  }
}

function quietly(act: () => void): void {
  try {
    act()
  } catch {
    // Whatever it was, the rest still has to be put away.
  }
}
