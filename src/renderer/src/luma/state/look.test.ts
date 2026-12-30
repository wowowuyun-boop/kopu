import { expect, it, vi } from 'vitest'

vi.mock('@/app-shell/chrome/ui-zoom', () => ({ applyUIZoom: vi.fn() }))

const stubDom = (stored: Record<string, string> = {}) => {
  const map = new Map<string, string>(Object.entries(stored))
  const attrs = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v)
  })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn() }))
  vi.stubGlobal('document', {
    documentElement: {
      removeAttribute: vi.fn((k: string) => void attrs.delete(k)),
      setAttribute: vi.fn((k: string, v: string) => void attrs.set(k, v)),
      getAttribute: (k: string) => attrs.get(k) ?? null
    }
  })
  return { map, attrs }
}

it('reads legacy grey and white values as the unified light option', async () => {
  vi.resetModules()
  stubDom({ 'luma.look': 'white' })
  const { readLumaColors, isLumaDark } = await import('./look')
  expect(readLumaColors('grey')).toBe('grey')
  expect(readLumaColors('white')).toBe('grey')
  expect(readLumaColors(null)).toBe('grey')
  expect(readLumaColors('dark')).toBe('dark')
  expect(readLumaColors('system')).toBe('system')
  expect(isLumaDark()).toBe(false)
})

it('defaults botSwitchFeel to soft, persists changes immediately, and updates data-bot-switch-feel', async () => {
  vi.resetModules()
  const { map, attrs } = stubDom()
  const { readBotSwitchFeel, setBotSwitchFeel } = await import('./look')

  expect(readBotSwitchFeel(null)).toBe('soft')
  expect(readBotSwitchFeel('unknown')).toBe('soft')
  expect(readBotSwitchFeel('crisp')).toBe('crisp')
  expect(readBotSwitchFeel('bouncy')).toBe('bouncy')
  expect(attrs.get('data-bot-switch-feel')).toBe('soft')

  setBotSwitchFeel('bouncy')
  expect(map.get('botSwitchFeel')).toBe('bouncy')
  expect(attrs.get('data-bot-switch-feel')).toBe('bouncy')

  // Reloading module with persisted value restores bouncy immediately on startup
  vi.resetModules()
  const { attrs: attrsAfterReload } = stubDom({ botSwitchFeel: map.get('botSwitchFeel')! })
  await import('./look')
  expect(attrsAfterReload.get('data-bot-switch-feel')).toBe('bouncy')
})
