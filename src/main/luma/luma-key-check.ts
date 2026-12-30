// 密钥填进来先真的试一次，DeepSeek 认了才存。问的是余额，不花钱；密钥只发给 DeepSeek，不写进任何记录。
import { fetchDeepSeekUsage } from '../rate-limits/providers/deepseek/deepseek-fetcher'
import { LumaError } from './luma-store'

export async function tryDeepSeekKey(key: string): Promise<void> {
  const { prepaidBalance, usageMetadata } = await fetchDeepSeekUsage(key, 'saved')
  if (prepaidBalance) {
    return
  }
  throw usageMetadata?.failureKind === 'stale-token'
    ? new LumaError('key_refused', '密钥无效，请检查是否复制完整。')
    : new LumaError('key_untried', '无法连接 DeepSeek，请检查网络后重试。')
}
