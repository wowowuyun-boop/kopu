import { afterEach, describe, expect, it, vi } from 'vitest'
import { orcaCallbackOutcome, orcaCallbackReceivedPage } from './profile-cloud-callback-page'

const page = (): string =>
  orcaCallbackReceivedPage() +
  orcaCallbackOutcome({ ok: true, heading: 'Signed in', line: 'You can close this tab and return to Orca.' })

describe('the page a sign-in ends on', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('names Kopu, and Orca nowhere, in Kopu', () => {
    vi.stubEnv('LUMA_ROOT', 'C:/data')
    expect(page()).toContain('return to Kopu.')
    expect(page()).toContain('<title>Kopu</title>')
    expect(page()).not.toContain('Orca')
  })

  it('stays Orca in Orca', () => {
    vi.stubEnv('LUMA_ROOT', '')
    expect(page()).toContain('return to Orca.')
  })
})
