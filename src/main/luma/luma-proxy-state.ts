// Whether Luma's own proxy answers, so a failed chat says "代理没有打开" instead of an English network error.
import { connect } from 'node:net'
import { explainProviderDiagnostics } from '../../shared/agent-session/failures/agent-session-failure'

const EVERY_MS = 5_000
let down = false
let timer: ReturnType<typeof setInterval> | null = null

const port = (): number | null => {
  try {
    return Number(new URL(process.env.LUMA_PROXY ?? '').port) || 80
  } catch {
    return null
  }
}

export const PROXY_DOWN_TEXT = process.env.LUMA_MODE === 'public' ? '代理连不上，请检查设置里的代理地址' : '代理没有打开，请先启动 v2rayN'

function probe(): void {
  const to = port()
  if (to === null) {
    return
  }
  const socket = connect({ host: new URL(process.env.LUMA_PROXY!).hostname, port: to, timeout: 2_000 })
  const settle = (failed: boolean): void => {
    socket.destroy()
    down = failed
  }
  socket.once('connect', () => settle(false))
  socket.once('timeout', () => settle(true))
  socket.once('error', () => settle(true))
}

export function watchLumaProxy(): void {
  if (timer || port() === null) {
    return
  }
  explainProviderDiagnostics((text) => withProxyCause(text))
  probe()
  timer = setInterval(probe, EVERY_MS)
  timer.unref()
}

export const lumaProxyDown = (): boolean => down

const NETWORK_WORDS =
  /transport|network|fetch|connect|ECONN|ENOTFOUND|timed? ?out|proxy|stream|socket|unreachable|sending request|error decoding|dns/i

/** A network error in the owner's words while the proxy is down; any other error as it is. */
export const withProxyCause = (detail: string, isDown = down): string =>
  isDown && !detail.includes(PROXY_DOWN_TEXT) && NETWORK_WORDS.test(detail)
    ? `${PROXY_DOWN_TEXT}。连接后请重新发送。`
    : detail
