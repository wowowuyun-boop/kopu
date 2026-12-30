import { describe, expect, it } from 'vitest'
import {
  activeLumaRightSlot,
  canFitLumaRightPanel,
  closeLumaPanel,
  collapseLumaRight,
  isLumaPanelOverlay,
  isLumaTodayWanted,
  openLumaPanel,
  openLumaToday,
  readLumaPanelState,
  readStoredDock,
  resetLumaPanelForTest,
  toggleLumaPanel
} from './panel'

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    }
  }
}

describe('luma right-card slot (今天 / 资料栏 / 文件)', () => {
  it('defaults to docked 「今天」 whenever chat retains >= 480px (1180/1188/1360/1600), even when all sections are empty', () => {
    resetLumaPanelForTest()
    // 1180 with full 288px sidebar leaves 472px (< 480px) -> yields; with folded 68px rail leaves 692px -> fits.
    expect(canFitLumaRightPanel(1180, false)).toBe(false)
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1180,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBeNull()
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1180,
        rail: true,
        state: readLumaPanelState()
      })
    ).toBe('today')

    // Exact 480px chat boundary (1188px), typical owner window (1360px), and wide window (1600px) -> docked open.
    for (const width of [1188, 1360, 1600]) {
      expect(canFitLumaRightPanel(width, false)).toBe(true)
      expect(isLumaTodayWanted(width, false, 'on', false)).toBe(true)
      expect(
        activeLumaRightSlot({
          hasOpenArea: false,
          windowWidth: width,
          rail: false,
          state: readLumaPanelState()
        })
      ).toBe('today')
    }
  })

  it('returns to 「今天」 after closing 资料栏 or closing open files without leaving the right slot empty', () => {
    resetLumaPanelForTest()
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBe('today')

    // Click Bot header -> 资料栏; toggle/close 资料栏 -> back to 「今天」
    openLumaPanel()
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBe('profile')
    toggleLumaPanel('profile')
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBe('today')

    // Explicit closeLumaPanel also returns to 「今天」
    openLumaPanel()
    closeLumaPanel()
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBe('today')

    // Opening files replaces slot with 'files'; closing files returns directly to 「今天」
    expect(
      activeLumaRightSlot({
        hasOpenArea: true,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBe('files')
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBe('today')
  })

  it('remembers explicit collapse via » and reopens via 「今天」', () => {
    resetLumaPanelForTest()
    collapseLumaRight(true)
    expect(readLumaPanelState().todayAuto).toBe('off')
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBeNull()

    // While explicitly collapsed, opening & closing profile returns to collapsed (not forcing Today)
    openLumaPanel()
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBe('profile')
    closeLumaPanel()
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBeNull()

    // Clicking 「今天」 reopens and restores docked-open preference
    openLumaToday(false)
    expect(readLumaPanelState().todayAuto).toBe('on')
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBe('today')
  })

  it('invalidates legacy luma.today.auto=off once on upgrade, then respects new collapse preference', () => {
    const storage = memoryStorage({ 'luma.today.auto': 'off' })
    // First boot after upgrade ignores old off flag and migrates to v2 = on
    expect(readStoredDock(storage)).toBe('on')
    expect(storage.getItem('luma.today.auto')).toBeNull()
    expect(storage.getItem('luma.right.dock.v2')).toBe('on')

    // User subsequently collapses in the new version -> persisted and respected on next boot
    storage.setItem('luma.right.dock.v2', 'off')
    expect(readStoredDock(storage)).toBe('off')
  })

  it('automatically yields when window narrows below fit threshold and returns when widened without marking collapsed', () => {
    resetLumaPanelForTest()
    // Open at 1360
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBe('today')

    // Narrow to 960 -> yields automatically, todayAuto stays 'on'
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 960,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBeNull()
    expect(readLumaPanelState().todayAuto).toBe('on')

    // Manual overlay open while narrow, then close overlay without marking docked collapsed
    openLumaToday(true)
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 960,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBe('today')
    collapseLumaRight(false)
    expect(readLumaPanelState().todayAuto).toBe('on')

    // Widen back to 1360 -> automatically returns to docked 「今天」
    expect(
      activeLumaRightSlot({
        hasOpenArea: false,
        windowWidth: 1360,
        rail: false,
        state: readLumaPanelState()
      })
    ).toBe('today')
  })

  it('switches to overlay when remaining chat width beside 340px card + 8px gap falls below 480px', () => {
    expect(isLumaPanelOverlay(1360, false)).toBe(false)
    expect(isLumaPanelOverlay(1188, false)).toBe(false)
    expect(isLumaPanelOverlay(1187, false)).toBe(true)
    expect(isLumaPanelOverlay(800, true)).toBe(true)
    expect(isLumaPanelOverlay(520, true)).toBe(true)
  })
})
