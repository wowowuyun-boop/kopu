// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

vi.mock('@/components/bots/use-bot-agent-choices', () => ({
  useBotAgentMenu: () => ({ model: {}, choices: ['opencode', 'claude', 'codex', 'dsh'], defaultAgent: 'opencode' })
}))
const { useLumaAgentMenu } = await import('./agent-menu')

it('leaves out programs of this computer whose steps Kopu can not ask about first', () => {
  const { result } = renderHook(() => useLumaAgentMenu('local', true))
  expect(result.current).toMatchObject({ choices: ['claude', 'codex', 'dsh'], defaultAgent: undefined })
})
