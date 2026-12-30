// How big Luma's window opens, and what it goes back to from maximized.
import type { BrowserWindow, Rectangle } from 'electron'

/** Narrow enough for a phone-wide chat beside something else. */
export const LUMA_MIN_WIDTH = 360
export const LUMA_MIN_HEIGHT = 460

/** Bounds this close to the whole screen were never a size someone chose. */
const FILLS = 0.96

const within = (value: number, least: number, most: number): number =>
  Math.round(Math.max(least, Math.min(value, most)))

function comfortable(area: Rectangle): Rectangle {
  const width = within(area.width * 0.74, LUMA_MIN_WIDTH, Math.min(1280, area.width))
  const height = within(area.height * 0.86, LUMA_MIN_HEIGHT, Math.min(900, area.height))
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height
  }
}

/** The window of the first pages: as wide as a phone, in the middle of the screen, clear of the taskbar. */
export const FIRST_RUN_WIDTH = 400
export const FIRST_RUN_HEIGHT = 604
export function firstRunBounds(area: Rectangle): Rectangle {
  const width = Math.min(FIRST_RUN_WIDTH, area.width)
  const height = within(area.height - 24, LUMA_MIN_HEIGHT, FIRST_RUN_HEIGHT)
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height
  }
}

/** `area` is the work area of the screen `saved` is on. */
export function lumaStartBounds(
  saved: Rectangle | undefined,
  maximized: boolean,
  area: Rectangle
): { bounds: Rectangle; maximized: boolean } {
  if (!saved) {
    // The first time: the whole screen, with a comfortable size to go back to.
    return { bounds: comfortable(area), maximized: true }
  }
  if (saved.width >= area.width * FILLS && saved.height >= area.height * FILLS) {
    // It filled the screen without being maximized, so restoring it changed nothing.
    return { bounds: comfortable(area), maximized: true }
  }
  const width = within(saved.width, LUMA_MIN_WIDTH, area.width)
  const height = within(saved.height, LUMA_MIN_HEIGHT, area.height)
  return {
    bounds: {
      x: within(saved.x, area.x, area.x + area.width - width),
      y: within(saved.y, area.y, area.y + area.height - height),
      width,
      height
    },
    maximized
  }
}

/** At 150% and the like a new window comes out a few pixels larger than asked, and would grow at every start. */
export function keepLumaSize(window: Pick<BrowserWindow, 'getBounds' | 'setBounds'>, asked: Rectangle): void {
  const over = (): { width: number; height: number } => {
    const { width, height } = window.getBounds()
    return { width: width - asked.width, height: height - asked.height }
  }
  const first = over()
  if (first.width === 0 && first.height === 0) {
    return
  }
  window.setBounds(asked)
  // Between two pixels it still rounds up by one.
  const left = over()
  if (left.width > 0 || left.height > 0) {
    window.setBounds({ ...asked, width: asked.width - Math.max(0, left.width), height: asked.height - Math.max(0, left.height) })
  }
}
