import { sharedPromiseSettlementWaiters } from '../../shared/concurrency/promise-settlement-waiters'
import { normalizeProxyUrl, type NetworkProxySettings } from '../../shared/network/network-proxy'
import { readNetworkProxySettings } from '../browser/network/execution-routes/browser-network-proxy-settings-source'
import {
  applyProxyEnvToChild,
  GO_NET_HTTP_UNSUPPORTED_PROXY_PROTOCOLS,
  hasAnyInheritedProxyEnv,
  hasEnvKeyValue,
  readInheritedBypassRules
} from './configured-proxy-child-env'
import type { ProxySession } from './electron-default-proxy-session'
import { isProxySessionPinnedOverride } from './proxy-settings'
import {
  coalescedProxySessionReadiness,
  coalescedResolveProxy,
  readCachedSystemProxyLookup,
  safeDefaultProxySession
} from './system-proxy-lookup-cache'
import {
  buildSettingsGoBypassRules,
  excludeTargetsBypassedByNoProxy,
  MAX_PARSED_SYSTEM_PROXIES,
  parseProxyBypassTarget,
  parseSystemProxyRule,
  type ParsedSystemProxyRules
} from './system-proxy-pac-rules'

const SYSTEM_PROXY_LOOPBACK_BYPASS = ['localhost', '127.0.0.1', '::1'] as const
export const DEFAULT_SYSTEM_PROXY_RESOLVE_TIMEOUT_MS = 3_000

export type ResolvedChildProxyEnv = {
  env: NodeJS.ProcessEnv | undefined
  fallbackEnvs: NodeJS.ProcessEnv[]
  source:
    | 'inherited'
    | 'settings'
    | 'system'
    | 'unsupported-system-proxy'
    | 'conflicting-system-proxy'
    | 'none'
}

/** Go's net/http.ProxyFromEnvironment reads HTTPS_PROXY/https_proxy for https and HTTP_PROXY/http_proxy for http (never ALL_PROXY). */
function hasInheritedGoProxyForUrls(
  env: NodeJS.ProcessEnv,
  targetUrls: readonly string[],
  platform: NodeJS.Platform
): boolean {
  const schemes = new Set<string>()
  for (const raw of targetUrls) {
    try {
      schemes.add(new URL(raw).protocol)
    } catch {
      continue
    }
  }
  if (schemes.size === 0) {
    return hasAnyInheritedProxyEnv(env)
  }
  return [...schemes].every((scheme) =>
    hasEnvKeyValue(
      env,
      scheme === 'http:' ? ['HTTP_PROXY', 'http_proxy'] : ['HTTPS_PROXY', 'https_proxy'],
      platform
    )
  )
}

async function awaitBounded<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<{ ok: true; value: T } | { ok: false }> {
  const waiters = sharedPromiseSettlementWaiters(promise)
  if (signal?.aborted || timeoutMs <= 0) {
    return { ok: false }
  }
  try {
    const value = await waiters.wait({ signal, timeoutMs, deferSettled: true })
    return { ok: true, value }
  } catch {
    return { ok: false }
  }
}

/** Precedence: inherited Go-usable proxy env > Orca Settings proxy > OS system proxy (Chromium session). */
export async function resolveConfiguredOrSystemProxyEnv(
  env: NodeJS.ProcessEnv | undefined,
  options: {
    settings?: NetworkProxySettings
    targetUrls: readonly string[]
    proxySession?: ProxySession | null
    platform?: NodeJS.Platform
    signal?: AbortSignal
    resolveTimeoutMs?: number
    requireResolution?: boolean
    /** Opt-in TTL for reusing settled system-proxy lookups; callers that opt in must invalidate on proxy connect errors. */
    cacheTtlMs?: number
  }
): Promise<ResolvedChildProxyEnv> {
  const platform = options.platform ?? process.platform
  const baseEnv = env ?? process.env
  if (hasInheritedGoProxyForUrls(baseEnv, options.targetUrls, platform)) {
    return { env, fallbackEnvs: [], source: 'inherited' }
  }
  const unbypassed = excludeTargetsBypassedByNoProxy(
    readInheritedBypassRules(baseEnv, platform),
    options.targetUrls
  )
  if (unbypassed.allBypassed) {
    return { env, fallbackEnvs: [], source: 'none' }
  }
  const activeTargetUrls = unbypassed.targetUrls
  const settings = options.settings ?? readNetworkProxySettings()
  if (settings?.httpProxyUrl?.trim()) {
    const configured = normalizeProxyUrl(settings.httpProxyUrl)
    if (
      !configured.ok ||
      !configured.value ||
      GO_NET_HTTP_UNSUPPORTED_PROXY_PROTOCOLS.has(new URL(configured.value).protocol)
    ) {
      return { env, fallbackEnvs: [], source: 'none' }
    }
    const bypass = buildSettingsGoBypassRules(settings.httpProxyBypassRules, activeTargetUrls)
    if (bypass.allBypassed) {
      return { env, fallbackEnvs: [], source: 'none' }
    }
    return {
      env: applyProxyEnvToChild(baseEnv, configured.value, bypass.rules, {
        preserveExistingSchemeKeys: true,
        platform
      }),
      fallbackEnvs: [],
      source: 'settings'
    }
  }
  if (options.signal?.aborted) {
    return { env, fallbackEnvs: [], source: 'none' }
  }
  const unavailable = (): ResolvedChildProxyEnv => {
    if (options.requireResolution) throw new Error('系统代理读取失败，请重试。')
    return { env, fallbackEnvs: [], source: 'none' }
  }
  const proxySession =
    options.proxySession !== undefined ? options.proxySession : safeDefaultProxySession()
  if (!proxySession) {
    return unavailable()
  }

  const deadline =
    Date.now() + (options.resolveTimeoutMs ?? DEFAULT_SYSTEM_PROXY_RESOLVE_TIMEOUT_MS)
  if (deadline - Date.now() <= 0) {
    return unavailable()
  }
  const readiness = coalescedProxySessionReadiness(proxySession)
  if (readiness !== true) {
    if (readiness === false) {
      return unavailable()
    }
    const settled = await awaitBounded(readiness, deadline - Date.now(), options.signal)
    if (!settled.ok || !settled.value) {
      return unavailable()
    }
  }
  if (options.signal?.aborted || deadline - Date.now() <= 0) {
    return unavailable()
  }
  // A session pinned to an app/env override (e.g. HTTP_PROXY-only startup pin) does not reflect OS system policy.
  if (isProxySessionPinnedOverride(proxySession)) {
    return unavailable()
  }

  const cacheTtlMs = options.cacheTtlMs && options.cacheTtlMs > 0 ? options.cacheTtlMs : 0
  const lookupNow = Date.now()
  const lookups = await Promise.all(
    activeTargetUrls.map(async (targetUrl) => {
      const cached =
        cacheTtlMs > 0 ? readCachedSystemProxyLookup(proxySession, targetUrl, lookupNow) : undefined
      if (cached !== undefined) {
        return { targetUrl, parsed: parseSystemProxyRule(cached) }
      }
      const resolved = await awaitBounded(
        coalescedResolveProxy(proxySession, targetUrl, cacheTtlMs),
        deadline - Date.now(),
        options.signal
      )
      return {
        targetUrl,
        parsed:
          resolved.ok && typeof resolved.value === 'string'
            ? parseSystemProxyRule(resolved.value)
            : null
      }
    })
  )

  const directHosts: string[] = []
  const proxiedRoutes: ParsedSystemProxyRules[] = []
  let hasStrictUnsupported = false
  let allLookupsSucceeded = true
  for (const { targetUrl, parsed } of lookups) {
    if (!parsed) {
      allLookupsSucceeded = false
      continue
    }
    if (options.requireResolution && !parsed.directFirst && !parsed.proxies.length) {
      if (parsed.hasUnsupportedProxy) return { env, fallbackEnvs: [], source: 'unsupported-system-proxy' }
      return unavailable()
    }
    if (parsed.directFirst || (parsed.proxies.length === 0 && parsed.hasDirectFallback)) {
      const host = parseProxyBypassTarget(targetUrl)?.host
      if (host) {
        directHosts.push(host)
      }
    } else if (parsed.proxies.length > 0) {
      proxiedRoutes.push(parsed)
    } else if (parsed.hasUnsupportedProxy && !parsed.hasDirectFallback) {
      hasStrictUnsupported = true
    }
  }

  if (options.requireResolution && !allLookupsSucceeded) return unavailable()
  if (hasStrictUnsupported) {
    return { env, fallbackEnvs: [], source: 'unsupported-system-proxy' }
  }
  if (proxiedRoutes.length === 0) {
    return { env, fallbackEnvs: [], source: 'none' }
  }

  // Only emit proxies permitted by every proxied origin so one Go HTTPS_PROXY never violates another origin's PAC rule.
  const orderedProxies = (
    proxiedRoutes.length === 1
      ? proxiedRoutes[0]!.proxies
      : proxiedRoutes[0]!.proxies.filter((proxy) =>
          proxiedRoutes.slice(1).every((route) => route.proxies.includes(proxy))
        )
  ).slice(0, MAX_PARSED_SYSTEM_PROXIES)
  const allowDirectFallback =
    allLookupsSucceeded && proxiedRoutes.every((route) => route.hasDirectFallback)
  if (orderedProxies.length === 0) {
    return {
      env,
      fallbackEnvs: [],
      source: allowDirectFallback && !options.requireResolution ? 'none' : 'conflicting-system-proxy'
    }
  }
  const extraBypass = [...SYSTEM_PROXY_LOOPBACK_BYPASS, ...directHosts]
  const envs = orderedProxies.map((proxyUrl) =>
    applyProxyEnvToChild(baseEnv, proxyUrl, extraBypass, {
      preserveExistingSchemeKeys: true,
      platform
    })
  )
  if (allowDirectFallback && !options.requireResolution) {
    envs.push(baseEnv)
  }
  return { env: envs[0], fallbackEnvs: envs.slice(1), source: 'system' }
}
