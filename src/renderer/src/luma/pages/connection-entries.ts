// 「连接」页的一行是什么：把已添加的连接、官方直连和更多应用归到同一种形状，每行只有一个状态。
import type { McpServerView } from '@/runtime/mcp-servers/mcp-servers-client'
import { APP_NAMES, APP_SLUGS, CONNECT_URL, type AppReply, type AppSlug } from '../../../../shared/luma/composio'
import {
  LUMA_TOOL_PRESETS,
  matchToolPreset,
  toolDisplayPurpose,
  toolNeedsSignIn,
  type LumaToolBrand,
  type LumaToolPreset
} from './connector-tools'

export type ConnectionState = 'off' | 'starting' | 'waiting' | 'on' | 'expired' | 'failed'

export type Connection = {
  /** The preset's id, the app's slug, or a custom server's own id. */
  key: string
  name: string
  brand: LumaToolBrand | AppSlug
  purpose: string
  /** Whose account it is signed in to, where the service says. */
  account?: string
  /** `direct`: the maker's own service. `hub`: through Composio, which keeps the sign-in. */
  via: 'direct' | 'hub' | 'custom'
  preset?: LumaToolPreset
  app?: AppSlug
  /** For an app behind the hub, the hub. */
  server?: McpServerView
  state: ConnectionState
  /** It was connected before whatever `state` says now, so it stays among the connected ones. */
  linked: boolean
  error?: string
  /** Nobody could say yet, or at all, whether this app is connected. */
  unsure?: 'asking' | 'unknown'
}

export type ActiveConnect = {
  key: string
  /** The browser is open, waiting for the owner. */
  waiting: boolean
  url?: string
  /** What the owner types on the page at `url`. */
  code?: string
}

const APP_PURPOSES: Record<AppSlug, string> = {
  gmail: '查找、阅读和发送邮件',
  github: '读取和修改仓库、议题和合并请求',
  googlecalendar: '查询日程，创建和修改活动',
  googledrive: '查找、整理和共享文件',
  outlook: '查看邮件、日历和联系人',
  slack: '搜索频道内容和发送消息'
}

/** What people may also type to find one. */
const OTHER_WORDS: Record<string, string> = {
  notion: '笔记 文档',
  feishu: 'feishu lark 文档',
  txdocs: 'tengxun tencent qq 文档 表格',
  dida: 'dida ticktick 待办',
  canva: '可画 设计 海报',
  gmail: '谷歌 邮箱',
  github: '代码',
  googlecalendar: '谷歌 calendar',
  googledrive: '谷歌 drive 云盘 网盘',
  outlook: '微软 microsoft 邮箱',
  slack: '聊天'
}

export const purposeOf = (key: string): string =>
  LUMA_TOOL_PRESETS.find(({ id }) => id === key)?.purpose ??
  (Object.hasOwn(APP_PURPOSES, key) ? APP_PURPOSES[key as AppSlug] : '')

export const DIRECT_PRESETS = LUMA_TOOL_PRESETS.filter(({ id }) => id !== 'composio')

/** GitHub has a connection of its own now; through Composio it stays only for those who connected it there. */
export const showsApp = (app: AppSlug, apps: AppReply['states']): boolean =>
  app !== 'github' || apps?.github === true

export const hubOf = (servers: readonly McpServerView[]): McpServerView | undefined =>
  servers.find((server) => server.detail === CONNECT_URL)

export const isLost = (server: Pick<McpServerView, 'signIn' | 'keyMissing'>): boolean =>
  server.keyMissing === true || server.signIn?.state === 'lost'

export function listConnections({
  servers,
  apps,
  active,
  errors,
  accounts = {}
}: {
  servers: readonly McpServerView[]
  /** Which apps behind the hub are connected; undefined while asking. */
  apps: AppReply['states']
  active: ActiveConnect | null
  errors: Readonly<Record<string, string>>
  accounts?: Readonly<Record<string, string | undefined>>
}): Connection[] {
  const stateOf = (key: string, server: McpServerView | undefined, on: boolean, lost: boolean) => {
    const error = errors[key]
    const state: ConnectionState =
      active?.key === key
        ? active.waiting
          ? 'waiting'
          : 'starting'
        : error
          ? 'failed'
          : on
            ? 'on'
            : lost
              ? 'expired'
              : 'off'
    return { key, state, linked: on || lost, ...(server ? { server } : {}), ...(error ? { error } : {}) }
  }
  const ofServer = (key: string, server: McpServerView | undefined) =>
    stateOf(key, server, server !== undefined && !toolNeedsSignIn(server), server !== undefined && isLost(server))

  const added = new Map<string, McpServerView>()
  const custom: McpServerView[] = []
  for (const server of servers) {
    const id = matchToolPreset(server)?.id
    if (id === 'composio') {
      continue
    }
    if (id && !added.has(id)) {
      added.set(id, server)
    } else {
      custom.push(server)
    }
  }
  const hub = hubOf(servers)
  const hubOn = hub !== undefined && !toolNeedsSignIn(hub)
  return [
    ...DIRECT_PRESETS.map((preset): Connection => ({
      name: preset.name,
      brand: preset.brand,
      purpose: preset.purpose,
      via: 'direct',
      preset,
      ...(accounts[preset.id] ? { account: accounts[preset.id] } : {}),
      ...ofServer(preset.id, added.get(preset.id))
    })),
    ...custom.map((server): Connection => ({
      name: server.name,
      brand: 'custom',
      purpose: toolDisplayPurpose(server),
      via: 'custom',
      ...ofServer(server.id, server)
    })),
    ...APP_SLUGS.filter((app) => showsApp(app, apps)).map((app): Connection => ({
      name: app === 'github' ? 'GitHub（Composio）' : APP_NAMES[app],
      brand: app,
      purpose: APP_PURPOSES[app],
      via: 'hub',
      app,
      ...stateOf(app === 'github' ? 'composio-github' : app, hub, hubOn && apps?.[app] === true, false),
      ...(hubOn && apps?.[app] === undefined ? { unsure: apps ? ('unknown' as const) : ('asking' as const) } : {})
    }))
  ]
}

export function findConnections(all: readonly Connection[], words: string): readonly Connection[] {
  const wanted = words.trim().toLocaleLowerCase()
  return wanted
    ? all.filter(({ key, name, purpose }) =>
        `${name} ${purpose} ${OTHER_WORDS[key] ?? ''}`.toLocaleLowerCase().includes(wanted)
      )
    : all
}

/** A name inside a sentence: a space beside Latin letters, none beside Chinese. */
export function nameIn(name: string): string {
  return `${/^[\x21-\x7e]/.test(name) ? ' ' : ''}${name}${/[\x21-\x7e]$/.test(name) ? ' ' : ''}`
}
export const nameAtEnd = (name: string): string => nameIn(name).trimEnd()
