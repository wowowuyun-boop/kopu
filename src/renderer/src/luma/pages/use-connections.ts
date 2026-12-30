// 「连接」页的数据与动作：读取已添加的连接，在浏览器里完成授权，断开。同一时间只进行一次授权，新的开始时上一次取消。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { onMcpServersChanged } from '@/lib/mcp-servers-changed-window-event'
import {
  addMcpServer,
  cancelMcpServerSignIn,
  readMcpServerList,
  removeMcpServer,
  startMcpServerSignIn,
  waitMcpServerSignIn,
  type McpServerView
} from '@/runtime/mcp-servers/mcp-servers-client'
import type { BotToolSignInAttemptView } from '../../../../shared/bot-tool-sign-in'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { CONNECT_URL, type AppSlug } from '../../../../shared/luma/composio'
import { isGitHubMcpUrl, type GitHubRequest, type GitHubStatus } from '../../../../shared/luma/github'
import { LUMA_HOME } from '../backend/luma-calls'
import { ALL_MCP_SERVER_WORKSPACES } from '../../../../shared/mcp-servers/mcp-servers'
import { noteAppConnected, useAppStates } from './app-states'
import { hubOf, listConnections, nameAtEnd, type ActiveConnect, type Connection } from './connection-entries'
import {
  connectorErrorWords,
  connectorSignInFailureWords,
  toolNeedsSignIn
} from './connector-tools'

const WAIT_RETRY_MS = 2_000
const APP_POLL_MS = 5_000
const APP_DEADLINE_MS = 180_000

export function openBrowserPage(url: string): void {
  void Promise.resolve(window.api?.shell?.openUrl?.(url)).catch(() => {
    toast.error('无法打开浏览器，请重试。')
  })
}

export type Connections = {
  list: readonly Connection[]
  hub: McpServerView | undefined
  loaded: boolean
  failed: boolean
  reload: () => void
  /** The server being disconnected. */
  removing: string | null
  connect: (entry: Connection) => void
  /** Signs in to the hub again, whichever app is needed next. */
  reconnectHub: () => void
  hubState: ActiveConnect | null
  hubError: string | undefined
  reopen: () => void
  canReopen: boolean
  /** To be typed on the service's own page, while one waits for it. */
  code: string | undefined
  cancel: () => void
  disconnect: (server: McpServerView, name: string) => Promise<boolean>
  /** Null once it is under way; otherwise why the address was not taken. */
  addCustom: (url: string) => Promise<string | null>
}

const HUB_KEY = 'composio'
const GITHUB = 'github'
/** Asks this computer only, so it may be often. */
const GITHUB_POLL_MS = 1_500

/** `quiet`: whoever shows it says itself how it went, as a card in the chat does. */
export function useConnections(quiet = false): Connections {
  const [servers, setServers] = useState<readonly McpServerView[]>([])
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [active, setActive] = useState<ActiveConnect | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [removing, setRemoving] = useState<string | null>(null)

  const mounted = useRef(true)
  /** Grows with each connect and cancel; an older one that is still running then stops by itself. */
  const turn = useRef(0)
  /** Ends the sign-in the browser is open for. */
  const stopFlow = useRef<(() => void) | null>(null)

  const load = useCallback(async () => {
    try {
      const list = await readMcpServerList(LUMA_HOME)
      if (mounted.current) {
        setServers(list.servers)
        setFailed(false)
      }
    } catch (error) {
      console.error('[luma] tools could not be read', error)
      if (mounted.current) {
        setFailed(true)
      }
    } finally {
      if (mounted.current) {
        setLoaded(true)
      }
    }
  }, [])

  const dropFlow = (): void => {
    stopFlow.current?.()
    stopFlow.current = null
  }

  useEffect(() => {
    mounted.current = true
    void load()
    const stop = onMcpServersChanged(() => void load(), LOCAL_EXECUTION_HOST_ID)
    return () => {
      mounted.current = false
      stop()
      dropFlow()
    }
  }, [load])

  const hub = hubOf(servers)
  const hubId = hub && !toolNeedsSignIn(hub) ? hub.id : undefined
  const apps = useAppStates(hubId, active !== null)

  const setError = (key: string, words: string | null): void =>
    setErrors((prev) => {
      const { [key]: _old, ...rest } = prev
      return words === null ? rest : { ...rest, [key]: words }
    })

  /** Runs one connect; `live` says whether it is still the latest. */
  const run = async (key: string, work: (live: () => boolean) => Promise<string | null>): Promise<void> => {
    const mine = (turn.current += 1)
    const live = (): boolean => mounted.current && turn.current === mine
    dropFlow()
    setError(key, null)
    setActive({ key, waiting: false })
    let words: string | null
    try {
      words = await work(live)
    } catch (error) {
      words = connectorErrorWords(error)
    }
    if (live()) {
      stopFlow.current = null
      setActive(null)
      setError(key, words)
    }
  }

  /** Why the browser sign-in did not finish, or null once it did (or once nobody waits for it). */
  const signIn = async (server: McpServerView, key: string, live: () => boolean): Promise<string | null> => {
    const started = await startMcpServerSignIn(LUMA_HOME, server.id, 'routed')
    if (!live()) {
      if (started.state === 'waiting') {
        cancelMcpServerSignIn(LUMA_HOME, started.flowId)
      }
      return null
    }
    if (started.state === 'failed') {
      return connectorSignInFailureWords(started.code)
    }
    if (started.state === 'waiting') {
      if (
        server.detail === CONNECT_URL &&
        new URL(started.authorizationUrl).origin !== 'https://connect.composio.dev'
      ) {
        cancelMcpServerSignIn(LUMA_HOME, started.flowId)
        return '无法确认登录地址，请稍后重试。'
      }
      stopFlow.current = () => cancelMcpServerSignIn(LUMA_HOME, started.flowId)
      setActive({ key, waiting: true, url: started.authorizationUrl })
      openBrowserPage(started.authorizationUrl)
      let { revision } = started
      for (;;) {
        let view: BotToolSignInAttemptView
        try {
          view = await waitMcpServerSignIn(LUMA_HOME, started.flowId, revision)
        } catch (error) {
          if (!live()) {
            return null
          }
          if (Date.now() > started.expiresAt) {
            return connectorSignInFailureWords('expired')
          }
          // Brief retry on transient transport errors; terminal errors fall out cleanly.
          if (/no longer active|not_found|invalid_argument/i.test(String(error))) {
            return connectorErrorWords(error)
          }
          await new Promise((resolve) => window.setTimeout(resolve, WAIT_RETRY_MS))
          if (!live()) {
            return null
          }
          continue
        }
        if (!live()) {
          return null
        }
        revision = view.revision
        if (view.state === 'failed') {
          return connectorSignInFailureWords(view.code)
        }
        if (view.state === 'done') {
          break
        }
      }
      stopFlow.current = null
      setActive({ key, waiting: false })
    }
    await load()
    return null
  }

  const connected = (name: string): void => {
    if (!quiet) {
      toast.success(`已连接${nameAtEnd(name)}`, { description: '所有 Bot 现在都可以使用。' })
    }
  }

  const connectServer = (key: string, name: string, find: () => Promise<McpServerView>): Promise<void> =>
    run(key, async (live) => {
      const server = await find()
      if (!live()) {
        return null
      }
      if (toolNeedsSignIn(server)) {
        const wrong = await signIn(server, key, live)
        if (wrong) {
          await load()
          return wrong
        }
      }
      if (live()) {
        connected(name)
      }
      return null
    })

  const add = async (source: string, name?: string): Promise<McpServerView> => {
    const added = await addMcpServer(LUMA_HOME, {
      source,
      ...(name ? { name } : {}),
      workspaces: ALL_MCP_SERVER_WORKSPACES
    })
    await load()
    return added
  }

  const connectApp = (app: AppSlug, name: string, key: string): Promise<void> =>
    run(key, async (live) => {
      const server = hub ?? (await add(CONNECT_URL, HUB_KEY))
      if (!live()) {
        return null
      }
      if (toolNeedsSignIn(server)) {
        const wrong = await signIn(server, key, live)
        if (wrong || !live()) {
          return wrong
        }
      }
      const trouble = '暂时无法连接，请检查网络和登录状态后重试。'
      try {
        const reply = await window.api.lumaApps({ kind: 'connect', id: server.id, app })
        if (!live()) {
          return null
        }
        if (reply.error) {
          return reply.error
        }
        if (!reply.active) {
          if (!reply.waiting) {
            return trouble
          }
          setActive({ key, waiting: true })
          const deadline = Date.now() + APP_DEADLINE_MS
          for (;;) {
            await new Promise((resolve) => window.setTimeout(resolve, APP_POLL_MS))
            if (!live()) {
              return null
            }
            const next = await window.api.lumaApps({ kind: 'status', id: server.id })
            if (!live()) {
              return null
            }
            if (next.states?.[app]) {
              break
            }
            if (Date.now() >= deadline) {
              return '尚未确认授权，请完成浏览器中的操作后重试。'
            }
          }
        }
      } catch {
        return trouble
      }
      noteAppConnected(server.id, app)
      connected(name)
      return null
    })

  /** GitHub signs in with a code typed on its own page, not by coming back to this computer. */
  const connectGitHub = (): Promise<void> =>
    run(GITHUB, async (live) => {
      const ask = (kind: GitHubRequest['kind']): Promise<GitHubStatus> =>
        window.api.lumaGitHub(kind === 'start' ? { kind, openBrowser: false } : { kind })
      stopFlow.current = () => void ask('cancel').catch(() => undefined)
      let now = await ask('start')
      while (now.state === 'waiting') {
        if (!live()) {
          return null
        }
        setActive({ key: GITHUB, waiting: true, url: now.verificationUri, code: now.userCode })
        await new Promise((resolve) => window.setTimeout(resolve, GITHUB_POLL_MS))
        if (!live()) {
          return null
        }
        now = await ask('status')
      }
      if (!live()) {
        return null
      }
      if (now.state !== 'connected') {
        return now.error ?? 'GitHub 登录未完成，请重试。'
      }
      setActive({ key: GITHUB, waiting: false })
      await load()
      if (live()) {
        connected('GitHub')
      }
      return null
    })

  const github = servers.find(({ detail }) => isGitHubMcpUrl(detail))
  const [account, setAccount] = useState<string>()
  const signedIn = github !== undefined && !toolNeedsSignIn(github)
  useEffect(() => {
    let stale = false
    if (signedIn) {
      void window.api?.lumaGitHub?.({ kind: 'status' }).then(
        (now) => !stale && setAccount(now.account),
        () => {}
      )
    } else {
      setAccount(undefined)
    }
    return () => {
      stale = true
    }
  }, [signedIn])

  const list = useMemo(
    () => listConnections({ servers, apps, active, errors, accounts: { [GITHUB]: account } }),
    [servers, apps, active, errors, account]
  )

  const cancel = (): void => {
    turn.current += 1
    dropFlow()
    setActive(null)
  }

  return {
    list,
    hub,
    loaded,
    failed,
    reload: () => void load(),
    removing,
    connect: ({ key, name, app, preset, server }) =>
      void (app
        ? connectApp(app, name, key)
        : key === GITHUB
          ? connectGitHub()
          : connectServer(key, name, async () => server ?? (await add(preset!.url, preset!.id)))),
    reconnectHub: () =>
      void run(HUB_KEY, async (live) => (hub ? signIn(hub, HUB_KEY, live) : null)),
    hubState: active?.key === HUB_KEY ? active : null,
    hubError: errors[HUB_KEY],
    reopen: () => active?.url && openBrowserPage(active.url),
    canReopen: active?.url !== undefined,
    code: active?.code,
    cancel,
    disconnect: async (server, name) => {
      const behind = server.detail === CONNECT_URL
      if (active && list.some(({ key, server: its }) => key === active.key && its?.id === server.id)) {
        cancel()
      }
      setRemoving(server.id)
      try {
        if (isGitHubMcpUrl(server.detail)) {
          const now = await window.api.lumaGitHub({ kind: 'disconnect' })
          if (now.state !== 'disconnected') {
            throw new Error(now.error ?? '')
          }
        } else {
          await removeMcpServer(LUMA_HOME, server.id)
        }
        setErrors({})
        await load()
        toast.success(`已断开${nameAtEnd(behind ? 'Composio' : name)}`)
        return true
      } catch (error) {
        toast.error(connectorErrorWords(error))
        return false
      } finally {
        if (mounted.current) {
          setRemoving(null)
        }
      }
    },
    addCustom: async (url) => {
      if (isGitHubMcpUrl(url)) {
        void connectGitHub()
        return null
      }
      let server: McpServerView
      try {
        server = await add(url)
      } catch (error) {
        return connectorErrorWords(error)
      }
      // The address may be one of the makers' own, which has a row of its own.
      const entry = listConnections({ servers: [server], apps: undefined, active: null, errors: {} }).find(
        ({ server: its }) => its?.id === server.id
      )
      if (entry && !entry.app && mounted.current) {
        void connectServer(entry.key, entry.name, async () => server)
      }
      return null
    }
  }
}
