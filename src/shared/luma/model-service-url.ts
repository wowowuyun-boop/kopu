// Base URL validation shared by Lumako model services and the team server's custom model host.

/** Normalizes a model service base URL: only https, or http on localhost / 127.0.0.1; no credentials,
 *  query string, or hash; strips trailing slashes. Returns null when invalid. */
export function normalizeModelServiceUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed || /[\s?#]/.test(trimmed)) {
    return null
  }
  // Reject bare authority credentials like `https://@host` that WHATWG URL silently strips.
  const schemeEnd = trimmed.indexOf('://')
  if (schemeEnd === -1) {
    return null
  }
  const afterScheme = trimmed.slice(schemeEnd + 3)
  const pathStart = afterScheme.indexOf('/')
  const authority = pathStart === -1 ? afterScheme : afterScheme.slice(0, pathStart)
  if (!authority || authority.includes('@')) {
    return null
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return null
  }
  if (parsed.protocol === 'https:') {
    if (!parsed.hostname) {
      return null
    }
  } else if (parsed.protocol === 'http:') {
    if (parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return null
    }
  } else {
    return null
  }
  const pathname = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${pathname}`
}
