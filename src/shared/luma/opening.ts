// 开场动画：主进程、开场窗口、主窗口三边的约定。桌面画面只在内存里走一趟，不落盘、不进日志。


/** Milliseconds. However it goes, nothing of it is left on the screen after these. */
export const OPENING_LIMITS = {
  /** From being asked to the first frame. */
  load: 9000,
  /** Of that, for the picture of the desktop. */
  picture: 3000,
  /** A window that says nothing for this long is stuck, and no key or click reaches it. */
  silent: 2500,
  /** From the first frame. */
  whole: 14000,
  /** The page for the name getting ready behind it. */
  page: 1500,
  /** The film fading off the window. */
  land: 1200,
  /** The main window waits this long for the page to ask for it; that page itself waits 15 seconds for the program. */
  ask: 16000
} as const

export type OpeningRect = { x: number; y: number; width: number; height: number }

/** `landed`: the card is up and waits for the page behind it. `over`: skipped, failed, or not to be shown at all. */
export type OpeningEnd = 'landed' | 'over'

/** Where the first page has its Bot, in its own pixels, and what is behind it. */
export type OpeningPage = { bot: OpeningRect | null; paper: string }

/** `rehearsal`: asked for with LUMA_FIRST_RUN=again on a copy that has its owner's Bots; nothing on the pages is saved. */
export type FirstRun = 'no' | 'yes' | 'rehearsal'

export type OpeningApi = {
  /** Shows it, or says at once that there is nothing to show. `again`: asked for in the settings. Never rejects. */
  play: (again?: boolean, dark?: boolean) => Promise<OpeningEnd>
  /** The page behind it is there. The main window comes up and the film fades off it. */
  land: (page: OpeningPage) => Promise<void>
  /** Takes everything of it away at once. */
  stop: () => Promise<void>
  /** Whether this start still has the first pages to go through, in their own small window. */
  first: () => Promise<FirstRun>
  /** The first pages are done with, for good: the small window becomes the program's own. */
  grow: () => Promise<void>
}

/** What one opening window is told. `pixels` is BGRA, top row first, and is gone from here once it is drawn. */
export type OpeningStage = {
  /** Another screen, which only darkens and lights up again. */
  side: boolean
  pixels: Uint8Array
  pixelWidth: number
  pixelHeight: number
  /** The top edge of the taskbar, in window pixels; the bottom of the screen when there is none to stand behind. */
  floor: number
  /** Where the main window waits, in window pixels: the light turns into a card of exactly this place and size. */
  card: OpeningRect
  /** The corners Windows gives a window here. */
  radius: number
  dark: boolean
  mouse: { x: number; y: number }
}
/** In the opening window's own pixels. */
export type OpeningTarget = { window: OpeningRect; bot: OpeningRect | null; paper: string }

export const OPENING_CHANNELS = {
  play: 'luma-opening:play',
  land: 'luma-opening:land',
  stop: 'luma-opening:stop',
  first: 'luma-opening:first',
  grow: 'luma-opening:grow',
  /** main → opening window */
  stage: 'luma-opening:stage',
  start: 'luma-opening:start',
  target: 'luma-opening:target',
  leave: 'luma-opening:leave',
  /** opening window → main */
  said: 'luma-opening:said'
} as const

/** `ready`: the first frame is drawn. `beat`: still going. `up`: the card waits. `skip`: a key or a click. `gone`:
 *  nothing left to see. */
export type OpeningSaid = 'ready' | 'beat' | 'up' | 'skip' | 'gone' | 'weak' | 'broken'
export const isOpeningSaid = (value: unknown): value is OpeningSaid =>
  ['ready', 'beat', 'up', 'skip', 'gone', 'weak', 'broken'].includes(value as string)
