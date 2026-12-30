import { expect, it, vi } from 'vitest'

const fetchDeepSeekUsage = vi.hoisted(() => vi.fn())
vi.mock('../rate-limits/providers/deepseek/deepseek-fetcher', () => ({ fetchDeepSeekUsage }))
const { tryDeepSeekKey } = await import('./luma-key-check')

const KEY = `sk-${'a'.repeat(32)}`
const said = (): Promise<string> => tryDeepSeekKey(KEY).then(() => '', String)

it('takes a key only when DeepSeek answers it with a balance', async () => {
  fetchDeepSeekUsage.mockResolvedValue({ prepaidBalance: { balances: [] } })
  expect(await said()).toBe('')
})

it('tells a refused key from a DeepSeek that can not be reached, and never quotes the key', async () => {
  fetchDeepSeekUsage.mockResolvedValue({ prepaidBalance: null, usageMetadata: { failureKind: 'stale-token' } })
  expect(await said()).toContain('密钥无效')
  for (const failureKind of ['network', 'server', 'rate-limited']) {
    fetchDeepSeekUsage.mockResolvedValue({ prepaidBalance: null, usageMetadata: { failureKind } })
    const words = await said()
    expect(words).toContain('无法连接')
    expect(words).not.toContain('aaaa')
  }
})
