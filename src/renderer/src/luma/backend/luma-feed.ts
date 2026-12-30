// 一直在变的后台数据（小卡、一句话状态）。后台没有这个接口时是 missing，界面整块不显示。
import { useCallback, useSyncExternalStore } from 'react'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type LumaFeedState<T> = {
  value: T | null
  /** `lost`: the last value may be old; it is being asked for again. */
  state: 'loading' | 'ready' | 'missing' | 'lost'
}

const LOADING: LumaFeedState<never> = { value: null, state: 'loading' }
const MISSING: LumaFeedState<never> = { value: null, state: 'missing' }
const ABSENT = new Set(['method_not_found', 'method_not_supported', 'unsupported_method'])
const AGAIN_MS = 5000

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : null

class LumaFeed {
  state: LumaFeedState<unknown> = LOADING
  private readonly listeners = new Set<() => void>()
  private round = 0
  private stop: (() => void) | undefined
  private again: number | undefined

  constructor(
    private readonly target: RuntimeClientTarget,
    private readonly method: string,
    private readonly params: unknown
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    if (this.listeners.size === 1) {
      this.open()
    }
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) {
        this.close()
      }
    }
  }

  private publish(state: LumaFeedState<unknown>): void {
    this.state = state
    this.listeners.forEach((listener) => listener())
  }

  private close(): void {
    this.round += 1
    window.clearTimeout(this.again)
    this.stop?.()
    this.stop = undefined
  }

  private open(): void {
    this.close()
    const round = this.round
    const live = (): boolean => round === this.round
    const lose = (error?: unknown): void => {
      if (!live()) {
        return
      }
      this.close()
      if (ABSENT.has(String(codeOf(error)))) {
        this.publish(MISSING)
        return
      }
      this.publish({ value: this.state.value, state: 'lost' })
      this.again = window.setTimeout(() => this.open(), AGAIN_MS)
    }
    subscribeRuntimeRpc(this.target, this.method, this.params, {
      onEvent: (value) => {
        // A stream closes with a frame of its own, which carries no data.
        if (typeof value === 'object' && value !== null && 'type' in value && value.type === 'end') {
          lose()
        } else if (live()) {
          this.publish({ value, state: 'ready' })
        }
      },
      onError: lose,
      onClose: lose
    }).then((handle) => {
      if (live()) {
        this.stop = handle.unsubscribe
      } else {
        handle.unsubscribe()
      }
    }, lose)
  }
}

const feeds = new Map<string, LumaFeed>()

/** `params` null: nothing to follow yet. */
export function useLumaFeed<T>(
  target: RuntimeClientTarget,
  method: string,
  params: Record<string, unknown> | null
): LumaFeedState<T> {
  const key = params ? JSON.stringify([target, method, params]) : null
  const subscribe = useCallback(
    (listener: () => void) => {
      if (key === null) {
        return () => {}
      }
      const [at, name, given] = JSON.parse(key) as [RuntimeClientTarget, string, object]
      const feed = feeds.get(key) ?? new LumaFeed(at, name, given)
      feeds.set(key, feed)
      return feed.subscribe(listener)
    },
    [key]
  )
  const read = useCallback(
    () => (key === null ? LOADING : (feeds.get(key)?.state ?? LOADING)) as LumaFeedState<T>,
    [key]
  )
  return useSyncExternalStore(subscribe, read)
}
