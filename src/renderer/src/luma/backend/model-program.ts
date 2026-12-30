// ChatGPT 和 Google 的账号各靠一个程序。电脑上没有的，点「登录」时先下好，再接着登录；用户自己装过的，用他自己的。
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store'
import {
  cancelManagedRuntimeInstall,
  installManagedRuntime,
  observeManagedRuntimeInstall,
  readManagedRuntimeInstall,
  subscribeManagedRuntimeInstalls,
  type ManagedRuntimeInstallSnapshot
} from '@/runtime/hosts/installation/managed-runtime-install-status'
import type { ManagedRuntimeOperation } from '../../../../shared/agent-launch/installation/managed-runtime-install'
import type { NetworkView } from '../../../../shared/luma/diagnostics'
import { usePicksNetwork } from '../state/edition'
import { megabytes, programFailure, stepWords } from './model-program-words'
import { call } from './luma-calls'

export type ProgramAgent = 'codex' | 'antigravity' | 'claude'
export type ModelProgram = {
  /** Nothing on this computer runs the account yet, so signing in fetches it first. */
  missing: boolean
  /** Not known yet whether anything has to be fetched. */
  checking: boolean
  /** 「第一次要下载，约 336 MB」, while nothing is under way. */
  size: string
  /** While it is being fetched. `percent` is null when there is nothing to count. */
  step: { words: string; percent: number | null } | null
  wrong: string | null
  /** Fetches it, and goes on to sign in once it is here. */
  fetch: () => void
  cancel: () => void
}

/** Who was pressed, and the last download before that: its end is not the answer to this press. Kept outside the row,
 *  which goes away with its page while the download goes on. */
const wanted = new Map<ProgramAgent, string | null>()
const caughtUp = new Set<string>()
const running = (operation: ManagedRuntimeOperation | null): boolean =>
  operation?.phase === 'downloading' || operation?.phase === 'extracting' || operation?.phase === 'verifying'

const SUBJECTS = {
  claude: { target: { kind: 'local' }, runtimeId: null, agent: 'claude' },
  codex: { target: { kind: 'local' }, runtimeId: null, agent: 'codex' },
  antigravity: { target: { kind: 'local' }, runtimeId: null, agent: 'antigravity' }
} as const
const NOT_ASKED: ManagedRuntimeInstallSnapshot = { kind: 'unknown' }

/** `onHere`: a press brought the program here; time to sign in. The owner's own copy has its programs along. */
export function useModelProgram(agent: ProgramAgent, onHere: () => void): ModelProgram {
  const fetches = usePicksNetwork()
  const subject = SUBJECTS[agent]
  useEffect(() => (fetches ? observeManagedRuntimeInstall(subject) : undefined), [fetches, subject])
  const read = useCallback(() => {
    const current = fetches ? readManagedRuntimeInstall(subject) : NOT_ASKED
    return current.kind === 'unknown' ? NOT_ASKED : current
  }, [fetches, subject])
  const snapshot = useSyncExternalStore(subscribeManagedRuntimeInstalls, read, read)
  const state = snapshot.kind === 'known' ? snapshot.state : null
  const operation = state?.operation?.kind === 'install' ? state.operation : null
  const missing = state !== null && state.source === null && state.available
  const [refused, setRefused] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [proxy, setProxy] = useState(false)

  const here = useRef(onHere)
  useEffect(() => {
    here.current = onHere
  })
  const source = state?.source ?? null
  const { id, phase } = operation ?? {}
  useEffect(() => {
    if (id && phase === 'succeeded' && !caughtUp.has(id)) {
      caughtUp.add(id)
      // A program just fetched is one more this computer has: every list of them is read again.
      const store = useAppStore.getState()
      store.clearLocalDetectedAgents()
      void store.ensureNativeDetectedAgents().catch(() => {})
    }
    const before = wanted.get(agent)
    if (before === undefined) {
      return
    }
    if (source !== null) {
      wanted.delete(agent)
      here.current()
    } else if (id !== before && (phase === 'failed' || phase === 'cancelled')) {
      wanted.delete(agent)
    }
  }, [agent, id, phase, source])

  const failed = phase === 'failed'
  useEffect(() => {
    if (failed) {
      call<NetworkView>('luma.network', {}).then(({ value }) => setProxy(value !== 'system'), () => {})
    }
  }, [failed, id])

  return {
    missing,
    checking: fetches && snapshot.kind !== 'known' && snapshot.kind !== 'readFailed',
    size: state?.downloadBytes ? `首次使用需下载，约 ${megabytes(state.downloadBytes)} MB` : '首次使用需下载，几百 MB',
    step: operation && running(operation) ? stepWords(operation) : asking ? { words: '准备下载…', percent: null } : null,
    wrong: refused ?? (failed && missing ? programFailure(operation?.error ?? '', proxy) : null),
    fetch: () => {
      wanted.set(agent, operation && !running(operation) ? operation.id : null)
      setRefused(null)
      setAsking(true)
      installManagedRuntime(subject)
        .catch((error: unknown) => {
          wanted.delete(agent)
          setRefused(programFailure(error instanceof Error ? error.message : '', proxy))
        })
        .finally(() => setAsking(false))
    },
    cancel: () => {
      wanted.delete(agent)
      if (operation && running(operation)) {
        void cancelManagedRuntimeInstall(subject, operation.id).catch(() => {})
      }
    }
  }
}
