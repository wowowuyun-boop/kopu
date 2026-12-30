import { resolveConfiguredOrSystemProxyEnv } from '../network/system-proxy-child-env'

const targets: Record<string, string[]> = {
  claude: ['https://api.anthropic.com/'],
  codex: ['https://chatgpt.com/', 'https://api.openai.com/', 'https://auth.openai.com/'],
  antigravity: ['https://oauth2.googleapis.com/', 'https://daily-cloudcode-pa.googleapis.com/'],
  dsh: ['https://api.deepseek.com/']
}

/** Only the public package without a manual address needs Chromium's current route at spawn. */
export async function lumaAgentProxy(agent: string): Promise<Record<string, string>> {
  const targetUrls = targets[agent]
  if (process.env.LUMA_MODE !== 'public' || process.env.LUMA_PROXY || !targetUrls) return {}
  const [https, http] = await Promise.all(
    [targetUrls, targetUrls.map((url) => url.replace('https:', 'http:'))].map((urls) =>
      resolveConfiguredOrSystemProxyEnv({}, { targetUrls: urls, requireResolution: true })
    )
  )
  for (const { source, env } of [https, http]) {
    if (
      source === 'unsupported-system-proxy' ||
      source === 'conflicting-system-proxy' ||
      ((agent === 'dsh' || agent === 'claude') && env?.HTTPS_PROXY?.startsWith('socks'))
    ) {
      throw new Error('当前模型不支持此系统代理，请切换至 HTTP 代理。')
    }
  }
  const HTTPS_PROXY = https.env?.HTTPS_PROXY
  const HTTP_PROXY = http.env?.HTTP_PROXY
  if (!HTTPS_PROXY && !HTTP_PROXY) return {}
  if (HTTPS_PROXY && HTTP_PROXY && https.env?.NO_PROXY !== http.env?.NO_PROXY) {
    throw new Error('当前模型不支持多份代理例外列表，请在代理软件中合并。')
  }
  return {
    ...(HTTPS_PROXY ? { HTTPS_PROXY } : {}),
    ...(HTTP_PROXY ? { HTTP_PROXY } : {}),
    NO_PROXY: https.env?.NO_PROXY ?? http.env?.NO_PROXY ?? '',
    ...(agent === 'dsh' ? { NODE_USE_ENV_PROXY: '1' } : {})
  }
}
