// 开场和软件接上的地方：第一次打开时主窗口先按小窗口的大小藏着，由引导那一页请它放；设置里也能再看一遍。
// 那几页走完，小窗口长成平常的大小（grow）。
import { execFile } from 'node:child_process'
import { release } from 'node:os'
import { join } from 'node:path'
import { app, ipcMain, screen, systemPreferences, type BrowserWindow } from 'electron'
import { OPENING_CHANNELS, OPENING_LIMITS, type OpeningEnd, type OpeningPage, type OpeningRect } from '../../../shared/luma/opening'
import { isBackgroundLaunch, isWindowlessLaunch } from '../../window/activation/foreground-activation-policy'
import { isFullTrustWindowSender } from '../../window/app-window-registry'
import { firstRunBounds, lumaStartBounds } from '../luma-window-bounds'
import { firstRun, noteFirstRunDone, noteOpeningPlayed } from './opening-first'
import { OpeningRun } from './opening-run'
import { openOpeningWindows } from './opening-windows'

const PAPER = '#f3f3f2'

type Held = { window: BrowserWindow; reveal: () => void; asked: NodeJS.Timeout }
let held: Held | null = null
let window: BrowserWindow | null = null
let revealing = false

function letGo(): void {
  if (!held) {
    return
  }
  const { reveal, asked } = held
  held = null
  clearTimeout(asked)
  revealing = true
  try {
    reveal()
  } finally {
    revealing = false
  }
}

/** True while the main window is to stay hidden; `reveal` is then called once, whatever happens. */
export function holdForOpening(main: BrowserWindow, reveal: () => void): boolean {
  if (held) {
    return true
  }
  // Only a first run has the page that asks for the opening (welcome/FirstRun.tsx); nobody waits for it elsewhere.
  if (firstRun() === 'no' || revealing || run.busy || isBackgroundLaunch() || isWindowlessLaunch()) {
    return false
  }
  // No page asked for the opening: the window comes up without it.
  const asked = setTimeout(() => {
    noteOpeningPlayed(app.getPath('userData'))
    letGo()
  }, OPENING_LIMITS.ask)
  held = { window: main, reveal, asked }
  main.once('closed', () => {
    run.stop('window closed')
    held = null
  })
  // Opened a second time, or from the tray: the window is wanted now.
  main.on('show', () => {
    if (!revealing && held) {
      held.reveal = () => {}
      run.stop('window wanted')
      letGo()
    }
  })
  return true
}

const isRemote = (): Promise<boolean> =>
  /^rdp/i.test(process.env.SESSIONNAME ?? '')
    ? Promise.resolve(true)
    : new Promise((resolve) => {
        execFile(
          join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/reg.exe'),
          ['query', 'HKCU\\Volatile Environment', '/s', '/v', 'SESSIONNAME'],
          { windowsHide: true, timeout: 1500 },
          (_error, out) => resolve(/RDP-/i.test(String(out)))
        )
      })

async function whyNot(): Promise<string | null> {
  if (process.platform !== 'win32') {
    return 'not Windows'
  }
  if (isBackgroundLaunch() || isWindowlessLaunch()) {
    return 'in the background'
  }
  if (systemPreferences.getAnimationSettings().prefersReducedMotion) {
    return 'reduced motion'
  }
  const { gpu_compositing: compositing, webgl } = app.getGPUFeatureStatus()
  if (![compositing, webgl].every((state) => state?.startsWith('enabled'))) {
    return 'no graphics card'
  }
  // What a picture of such a screen looks like is anyone's guess.
  if (/2084|HLG|HDR|SCRGB/i.test(homeDisplay().colorSpace)) {
    return 'bright screen'
  }
  return (await isRemote()) ? 'remote desktop' : null
}

const homeDisplay = (): Electron.Display =>
  window && !window.isDestroyed() ? screen.getDisplayMatching(window.getBounds()) : screen.getPrimaryDisplay()

let home: Electron.Display | null = null
let dark = false
/** Windows 11 rounds the corners of a window; before that they are square. */
const cornerRadius = (): number => (Number(release().split('.')[2] ?? 0) >= 22000 ? 8 : 0)
/** The window that waits hidden. Seen again from the settings there is none, and the card stands where it would. */
function cardOn({ bounds, workArea }: Electron.Display): OpeningRect {
  const at = held && window && !window.isDestroyed() ? window.getContentBounds() : firstRunBounds(workArea)
  return { ...at, x: at.x - bounds.x, y: at.y - bounds.y }
}
const run = new OpeningRun({
  whyNot,
  open: (said) => {
    home = homeDisplay()
    return openOpeningWindows(home, { card: cardOn(home), radius: cornerRadius(), dark }, said)
  },
  reveal: letGo,
  target: (page) => {
    if (!window || window.isDestroyed() || !home) {
      throw new Error('no window to turn into')
    }
    const { x, y } = home.bounds
    const zoom = window.webContents.getZoomFactor()
    const inside = window.getContentBounds()
    const outside = window.getBounds()
    const { bot } = page
    return {
      window: { ...outside, x: outside.x - x, y: outside.y - y },
      bot: bot && {
        x: inside.x - x + bot.x * zoom,
        y: inside.y - y + bot.y * zoom,
        width: bot.width * zoom,
        height: bot.height * zoom
      },
      paper: page.paper || PAPER
    }
  },
  focus: () => {
    if (window && !window.isDestroyed() && window.isVisible() && !isBackgroundLaunch()) {
      window.focus()
    }
  },
  note: (word) => console.warn('[luma] opening:', word)
})

const isRect = (value: unknown): value is OpeningRect =>
  typeof value === 'object' &&
  value !== null &&
  ['x', 'y', 'width', 'height'].every((key) => Number.isFinite((value as Record<string, unknown>)[key])) &&
  (value as OpeningRect).width > 0
const readPage = (value: unknown): OpeningPage => {
  const { bot, paper } = (value ?? {}) as Partial<Record<keyof OpeningPage, unknown>>
  return {
    bot: isRect(bot) ? bot : null,
    paper: typeof paper === 'string' && /^rgba?\([\d., ]+\)$/.test(paper) ? paper : ''
  }
}

/** Told which window it opens in front of. */
export function installLumaOpening(main: BrowserWindow): void {
  window = main
  for (const channel of [OPENING_CHANNELS.play, OPENING_CHANNELS.land, OPENING_CHANNELS.stop, OPENING_CHANNELS.first, OPENING_CHANNELS.grow]) {
    ipcMain.removeHandler(channel)
  }
  ipcMain.handle(OPENING_CHANNELS.play, async (event, again: unknown, inDark: unknown): Promise<OpeningEnd> => {
    // The owner's word of 2026-12-30: a first run goes straight to its pages. The film is only shown again from 「关于」.
    if (!isFullTrustWindowSender(event.sender) || again !== true) {
      noteOpeningPlayed(app.getPath('userData'))
      letGo()
      return 'over'
    }
    dark = inDark === true
    if (!run.busy) {
      if (held) {
        clearTimeout(held.asked)
      }
    }
    return run.play()
  })
  ipcMain.handle(OPENING_CHANNELS.land, (event, page: unknown) =>
    isFullTrustWindowSender(event.sender) ? run.land(readPage(page)) : undefined
  )
  ipcMain.handle(OPENING_CHANNELS.stop, (event) => {
    if (isFullTrustWindowSender(event.sender)) {
      run.stop()
      letGo()
    }
  })
  ipcMain.handle(OPENING_CHANNELS.first, (event) => (isFullTrustWindowSender(event.sender) ? firstRun() : 'no'))
  ipcMain.handle(OPENING_CHANNELS.grow, (event) => {
    if (isFullTrustWindowSender(event.sender) && firstRun() !== 'no') {
      noteFirstRunDone(app.getPath('userData'))
      letGo()
      grow(main)
    }
  })
}

/** Maximizing is the one change of size Windows animates itself. Going back from it gives the usual size, not the small one. */
function grow(main: BrowserWindow): void {
  if (main.isDestroyed()) {
    return
  }
  const { bounds, maximized } = lumaStartBounds(undefined, false, screen.getDisplayMatching(main.getBounds()).workArea)
  if (maximized && !main.isMaximized()) {
    main.once('unmaximize', () => main.setBounds(bounds))
    main.maximize()
  }
}
