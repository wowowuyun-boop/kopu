// 开场的窗口：截一次桌面，每块屏一个，放在最上面；放完、跳过、出错都整个销毁。
// 桌面画面只在内存里，从这里交给开场窗口就不再留；不写文件、不进日志。
import { app, BrowserWindow, desktopCapturer, screen, type Display, type NativeImage } from 'electron'
import { join } from 'node:path'
import { isOpeningSaid, OPENING_CHANNELS, OPENING_LIMITS, type OpeningSaid, type OpeningStage } from '../../../shared/luma/opening'
import { desktopRendererHtmlPath } from '../../window/desktop-bundle-paths'
import { resolveMainBundleDir } from '../../worker-threads/worker-thread-entry-path'
import type { OpeningWindows } from './opening-run'

/** More screens than this just stay as they are. */
const MOST_SCREENS = 4

const pixelsOf = ({ size, scaleFactor }: Display): { width: number; height: number } => ({
  width: Math.round(size.width * scaleFactor),
  height: Math.round(size.height * scaleFactor)
})

/** A screen that may not be looked at comes out black or empty. */
export function isBlank(pixels: Uint8Array): boolean {
  for (let i = 0; i < pixels.length; i += 4 * 97) {
    if (pixels[i]! > 10 || pixels[i + 1]! > 10 || pixels[i + 2]! > 10) {
      return false
    }
  }
  return true
}

async function takePictures(displays: readonly Display[]): Promise<Map<number, NativeImage>> {
  const sizes = displays.map(pixelsOf)
  const sources = await Promise.race([
    desktopCapturer.getSources({
      types: ['screen'],
      fetchWindowIcons: false,
      thumbnailSize: {
        width: Math.max(...sizes.map(({ width }) => width)),
        height: Math.max(...sizes.map(({ height }) => height))
      }
    }),
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error('no answer')), OPENING_LIMITS.picture)
    })
  ])
  const pictures = new Map<number, NativeImage>()
  for (const display of displays) {
    const source =
      sources.find(({ display_id: id }) => id === String(display.id)) ??
      (displays.length === 1 && sources.length === 1 ? sources[0] : undefined)
    if (source && !source.thumbnail.isEmpty()) {
      pictures.set(display.id, source.thumbnail)
    }
  }
  return pictures
}

/** The top edge of the taskbar; at another edge, or hidden until it is wanted, there is none to stand behind. */
export function floorOf({ bounds, workArea }: Pick<Display, 'bounds' | 'workArea'>): number {
  const under = bounds.y + bounds.height - (workArea.y + workArea.height)
  return under > 8 ? bounds.height - under : bounds.height
}

/** What only the first screen's window needs to know. */
export type OpeningCard = Pick<OpeningStage, 'card' | 'radius' | 'dark'>
type Shown = { window: BrowserWindow; ready: Promise<void> }

function openOne(display: Display, picture: NativeImage, side: boolean, card: OpeningCard, said: (what: OpeningSaid) => void): Shown {
  const window = new BrowserWindow({
    ...display.bounds,
    title: 'Kopu',
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    thickFrame: false,
    roundedCorners: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    enableLargerThanScreen: true,
    focusable: !side,
    webPreferences: {
      preload: join(resolveMainBundleDir(__dirname), 'luma-opening-preload.js'),
      // Its own session, kept in memory only.
      partition: 'luma-opening',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      spellcheck: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  })
  const contents = window.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event) => event.preventDefault())
  window.setAlwaysOnTop(true, 'screen-saver')
  // A window made for one screen can come out in another one's scale.
  window.setBounds(display.bounds)

  const { promise: ready, resolve, reject } = Promise.withResolvers<void>()
  const hear = (_event: unknown, what: unknown): void => {
    if (!isOpeningSaid(what)) {
      return
    }
    if (what === 'ready') {
      resolve()
    } else if (what === 'weak' || what === 'broken') {
      reject(new Error(what))
      if (!side) {
        said(what)
      }
    } else if (!side || what === 'skip') {
      said(what)
    }
  }
  contents.ipc.on(OPENING_CHANNELS.said, hear)
  const broke = (): void => {
    reject(new Error('gone'))
    said(side ? 'skip' : 'broken')
  }
  contents.on('render-process-gone', broke)
  contents.on('unresponsive', broke)
  window.on('closed', broke)

  const stage: OpeningStage = {
    side,
    pixels: picture.toBitmap(),
    pixelWidth: picture.getSize().width,
    pixelHeight: picture.getSize().height,
    floor: floorOf(display),
    ...card,
    mouse: ((at) => ({ x: at.x - display.bounds.x, y: at.y - display.bounds.y }))(screen.getCursorScreenPoint())
  }
  window
    .loadFile(desktopRendererHtmlPath('opening.html'))
    .then(() => {
      contents.send(OPENING_CHANNELS.stage, stage)
      stage.pixels = new Uint8Array()
    })
    .catch(reject)
  return { window, ready }
}

/** `home`: the screen the main window will be on. That one gets the frog, the others only darken. */
export async function openOpeningWindows(home: Display, card: OpeningCard, said: (what: OpeningSaid) => void): Promise<OpeningWindows> {
  const displays = [home, ...screen.getAllDisplays().filter(({ id }) => id !== home.id)].slice(0, MOST_SCREENS)
  const pictures = await takePictures(displays)
  const mine = pictures.get(home.id)
  const want = pixelsOf(home)
  if (!mine || Math.abs(mine.getSize().width - want.width) > 2 || Math.abs(mine.getSize().height - want.height) > 2 || isBlank(mine.toBitmap())) {
    throw new Error('no picture of the screen')
  }
  const all = new Set<BrowserWindow>()
  let closing = false
  let heard = 0
  const stops: (() => void)[] = []
  const destroy = (): void => {
    closing = true
    stops.splice(0).forEach((stop) => stop())
    for (const window of all) {
      if (!window.isDestroyed()) {
        window.destroy()
      }
    }
    all.clear()
  }
  const hear = (what: OpeningSaid): void => {
    heard = Date.now()
    if (!closing && what !== 'beat') {
      said(what)
    }
  }
  try {
    const main = openOne(home, mine, false, card, hear)
    all.add(main.window)
    const sides = displays.slice(1).flatMap((display) => {
      const picture = pictures.get(display.id)
      if (!picture) {
        return []
      }
      const side = openOne(display, picture, true, card, hear)
      all.add(side.window)
      return [side]
    })
    pictures.clear()
    const [first, ...rest] = await Promise.allSettled([main.ready, ...sides.map(({ ready }) => ready)])
    if (first.status === 'rejected') {
      throw first.reason
    }
    sides.forEach(({ window }, i) => {
      if (rest[i]?.status === 'rejected') {
        all.delete(window)
        window.removeAllListeners('closed')
        window.destroy()
      }
    })
    const skip = (): void => hear('skip')
    for (const event of ['display-added', 'display-removed', 'display-metrics-changed'] as const) {
      screen.on(event as 'display-added', skip)
      stops.push(() => screen.off(event as 'display-added', skip))
    }
    app.on('before-quit', destroy)
    stops.push(() => app.off('before-quit', destroy))

    const send = (window: BrowserWindow, channel: string, value?: unknown): void => {
      if (!window.isDestroyed()) {
        window.webContents.send(channel, value)
      }
    }
    return {
      start: () => {
        for (const window of all) {
          if (window === main.window) {
            window.show()
            window.focus()
            window.moveTop()
          } else {
            window.showInactive()
          }
          send(window, OPENING_CHANNELS.start)
        }
        // Someone went on to something else.
        main.window.once('blur', skip)
        heard = Date.now()
        const watch = setInterval(() => {
          if (Date.now() - heard > OPENING_LIMITS.silent) {
            clearInterval(watch)
            hear('broken')
          }
        }, 500)
        stops.push(() => clearInterval(watch))
      },
      target: (target) => {
        main.window.off('blur', skip)
        for (const window of all) {
          send(window, window === main.window ? OPENING_CHANNELS.target : OPENING_CHANNELS.leave, target)
        }
      },
      leave: () => {
        for (const window of all) {
          // Nothing of it stands in the way of a click any more.
          if (!window.isDestroyed()) {
            window.setIgnoreMouseEvents(true)
          }
          send(window, OPENING_CHANNELS.leave)
        }
      },
      destroy
    }
  } catch (error) {
    destroy()
    throw error
  }
}

