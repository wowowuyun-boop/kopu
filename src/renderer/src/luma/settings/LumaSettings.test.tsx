// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  updateSettings: vi.fn(),
  showLumaPage: vi.fn(),
  toggleLumaFull: vi.fn(),
  getZoomLevel: vi.fn(() => 0),
  setUi: vi.fn(() => Promise.resolve()),
  readLumaAbout: vi.fn(() => Promise.resolve({ version: '1.0.0', logsFolder: '/tmp/logs' }))
}))

vi.mock('@/store/actions', () => ({
  appStoreActions: { updateSettings: mocks.updateSettings }
}))
vi.mock('@/store/use-app-store-keys', () => ({
  useAppStoreKey: () => ({ agentPermissionDefault: 'ask' })
}))
vi.mock('@/app-shell/chrome/ui-zoom', () => ({
  applyUIZoom: vi.fn()
}))
vi.mock('../state/view', () => ({
  showLumaPage: mocks.showLumaPage,
  toggleLumaFull: mocks.toggleLumaFull,
  useLumaView: () => ({ full: false, tiny: false })
}))
vi.mock('../shell/LumaNav', () => ({
  LumaNavButton: () => null
}))
vi.mock('../backend/luma-calls', () => ({
  readLumaAbout: mocks.readLumaAbout
}))

import { setBotSwitchFeel, setLumaColors, setLumaGlide } from '../state/look'
import { LumaSettings } from './LumaSettings'

describe('LumaSettings unified page and botSwitchFeel', () => {
  beforeEach(() => {
    mocks.updateSettings.mockReset()
    mocks.showLumaPage.mockReset()
    mocks.toggleLumaFull.mockReset()
    mocks.getZoomLevel.mockReturnValue(0)
    ;(window as unknown as { api: unknown }).api = {
      ui: { getZoomLevel: mocks.getZoomLevel, set: mocks.setUi },
      shell: { openInFileManager: vi.fn(() => Promise.resolve()) }
    }
    setLumaColors('grey')
    setLumaGlide(true)
    setBotSwitchFeel('soft')
  })

  afterEach(() => {
    cleanup()
  })

  it('renders unified single-page settings with all controls and updates botSwitchFeel immediately', () => {
    const { container } = render(<LumaSettings tab="look" />)

    // All three groups on one page
    expect(screen.getByText('设置')).toBeTruthy()
    expect(screen.getByText('外观')).toBeTruthy()
    expect(screen.getByText('对话字号')).toBeTruthy()
    expect(screen.getByText('切换动画')).toBeTruthy()
    expect(screen.getByText('使用')).toBeTruthy()
    expect(screen.getByText('全屏')).toBeTruthy()
    expect(screen.getByText('平滑光标')).toBeTruthy()
    expect(screen.getByText('额度恢复后自动继续')).toBeTruthy()
    expect(screen.getByText('其他')).toBeTruthy()
    expect(screen.getByText('权限')).toBeTruthy()
    expect(screen.getByText('关于')).toBeTruthy()

    // Default botSwitchFeel is soft (index 1)
    const feelGroup = screen.getByRole('radiogroup', { name: '切换动画' })
    expect(feelGroup.getAttribute('data-active')).toBe('1')
    expect(document.documentElement.getAttribute('data-bot-switch-feel')).toBe('soft')

    // Switch to 干脆 (crisp) and Q 弹 (bouncy)
    fireEvent.click(screen.getByRole('radio', { name: '快速' }))
    expect(feelGroup.getAttribute('data-active')).toBe('0')
    expect(document.documentElement.getAttribute('data-bot-switch-feel')).toBe('crisp')
    expect(localStorage.getItem('botSwitchFeel')).toBe('crisp')

    fireEvent.click(screen.getByRole('radio', { name: '弹性' }))
    expect(feelGroup.getAttribute('data-active')).toBe('2')
    expect(document.documentElement.getAttribute('data-bot-switch-feel')).toBe('bouncy')
    expect(localStorage.getItem('botSwitchFeel')).toBe('bouncy')

    // Existing controls still wired: theme, full screen, smooth caret
    fireEvent.click(screen.getByRole('radio', { name: '深色' }))
    expect(mocks.updateSettings).toHaveBeenCalledWith({ theme: 'dark' })

    fireEvent.click(screen.getByRole('switch', { name: /全屏/ }))
    expect(mocks.toggleLumaFull).toHaveBeenCalledTimes(1)

    const glideSwitch = screen.getByRole('switch', { name: /平滑光标/ })
    expect(glideSwitch.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(glideSwitch)
    expect(glideSwitch.getAttribute('aria-checked')).toBe('false')

    const limitSwitch = screen.getByRole('switch', { name: /额度恢复后自动继续/ })
    expect(limitSwitch.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(limitSwitch)
    expect(mocks.updateSettings).toHaveBeenCalledWith({
      nativeChatAutoContinueAfterUsageLimit: false,
      nativeChatAutoContinueAfterUsageLimitDefaultedOn: true
    })

    // Click 权限 / 关于 navigates into sub-views
    fireEvent.click(screen.getByRole('button', { name: '权限' }))
    expect(mocks.showLumaPage).toHaveBeenCalledWith({ kind: 'settings', tab: 'permission' })

    fireEvent.click(screen.getByRole('button', { name: '关于' }))
    expect(mocks.showLumaPage).toHaveBeenCalledWith({ kind: 'settings', tab: 'about' })

    // Entrance sheet class present
    expect(container.querySelector('.lm-set-sheet')).not.toBeNull()
  })

  it('shows existing PermissionPage and AboutPage inside sub-views with back button to unified settings', () => {
    const { rerender } = render(<LumaSettings tab="permission" />)
    expect(screen.getByText('单独设置 Bot')).toBeTruthy()
    // Limit auto-continue toggle moved into unified 「使用」 section, not duplicated here
    expect(screen.queryByText(/恢复后.*自动继续/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    expect(mocks.showLumaPage).toHaveBeenCalledWith({ kind: 'settings', tab: 'look' })

    rerender(<LumaSettings tab="about" />)
    expect(screen.getByText('运行记录')).toBeTruthy()
  })
})
