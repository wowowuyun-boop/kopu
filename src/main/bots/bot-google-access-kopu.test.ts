import { afterEach, expect, it, vi } from 'vitest'
import { KOPU_APPS_NOTE } from '../../shared/luma/app-note'
import { botGoogleRefusal } from './bot-google-access'

afterEach(() => vi.unstubAllEnvs())

it('sends a Bot in Kopu to 「连接」, never to a card that would not show', () => {
  vi.stubEnv('LUMA_ROOT', 'C:/data')
  expect(botGoogleRefusal({ name: '呱呱', google: undefined })).toBe(KOPU_APPS_NOTE)
  expect(KOPU_APPS_NOTE.match(/orca [a-z]+ [a-z]+/g)).toEqual(['orca luma connect'])
  vi.stubEnv('LUMA_ROOT', '')
  expect(botGoogleRefusal({ name: '呱呱', google: undefined })).toContain('--offer google')
})
