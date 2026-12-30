// Kopu「连接」页的工具配置与中文文案（不暴露底层英文术语）。
import type { BotToolSignInFailure } from '../../../../shared/bot-tool-sign-in'
import { GITHUB_MCP_URL } from '../../../../shared/luma/github'
import type { McpServer } from '../../../../shared/mcp-servers/mcp-servers'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { formatLumaErrorWords } from '../bots/error-words'

type LumaPresetId = 'notion' | 'feishu' | 'txdocs' | 'dida' | 'canva' | 'github' | 'composio'
export type LumaToolBrand = LumaPresetId | 'custom'

export type LumaToolPreset = {
  id: LumaPresetId
  name: string
  url: string
  purpose: string
  brand: Exclude<LumaToolBrand, 'custom'>
}

export const COMPOSIO_DASHBOARD_URL = 'https://dashboard.composio.dev'

/** 官方提供远程服务且支持浏览器一键授权登录的工具。 */
export const LUMA_TOOL_PRESETS: readonly LumaToolPreset[] = [
  {
    id: 'notion',
    name: 'Notion',
    url: 'https://mcp.notion.com/mcp',
    purpose: '搜索、阅读和编辑页面与数据库',
    brand: 'notion'
  },
  {
    id: 'feishu',
    name: '飞书',
    url: 'https://mcp.feishu.cn/mcp',
    purpose: '搜索、阅读和编辑云文档与消息',
    brand: 'feishu'
  },
  {
    id: 'txdocs',
    name: '腾讯文档',
    url: 'https://docs.qq.com/openapi/mcp',
    purpose: '查找和编辑在线文档与表格',
    brand: 'txdocs'
  },
  {
    id: 'dida',
    name: '滴答清单',
    url: 'https://mcp.dida365.com',
    purpose: '查看、创建和完成任务',
    brand: 'dida'
  },
  {
    id: 'canva',
    name: 'Canva',
    url: 'https://mcp.canva.com/mcp',
    purpose: '查找、创建和导出设计',
    brand: 'canva'
  },
  {
    id: 'github',
    name: 'GitHub',
    url: GITHUB_MCP_URL,
    purpose: '读取和修改仓库、议题和合并请求',
    brand: 'github'
  },
  {
    id: 'composio',
    name: '更多应用',
    url: 'https://connect.composio.dev/mcp',
    purpose: 'Gmail、Google 日历、Outlook 等，由 Composio 提供',
    brand: 'composio'
  }
]

function normalizedEndpoint(value: string): string | null {
  try {
    const parsed = new URL(value.trim())
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/'
    return `${parsed.origin.toLowerCase()}${pathname}`
  } catch {
    return null
  }
}

export function matchToolPreset(server: Pick<McpServer, 'name' | 'detail'>): LumaToolPreset | null {
  const endpoint = normalizedEndpoint(server.detail)
  if (endpoint) {
    const byUrl = LUMA_TOOL_PRESETS.find((preset) => normalizedEndpoint(preset.url) === endpoint)
    if (byUrl) {
      return byUrl
    }
  }
  const lowered = server.name.trim().toLowerCase()
  return LUMA_TOOL_PRESETS.find((preset) => preset.id === lowered) ?? null
}

export function toolBrandOf(server: Pick<McpServer, 'name' | 'detail'>): LumaToolBrand {
  return matchToolPreset(server)?.brand ?? 'custom'
}

export function toolDisplayPurpose(server: Pick<McpServer, 'name' | 'detail'>): string {
  const preset = matchToolPreset(server)
  if (preset) {
    return preset.purpose
  }
  try {
    const parsed = new URL(server.detail)
    return `自定义工具 · ${parsed.host}`
  } catch {
    return '自定义工具'
  }
}

export function toolNeedsSignIn(server: Pick<McpServer, 'signIn' | 'keyMissing'>): boolean {
  return server.keyMissing === true || (server.signIn !== undefined && server.signIn.state !== 'signed-in')
}

export function parseCustomToolUrl(input: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = input.trim()
  if (!trimmed) {
    return { ok: false, error: '请输入工具地址。' }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, error: '地址格式不正确，请输入以 https:// 或 http:// 开头的完整地址。' }
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: '仅支持以 https:// 或 http:// 开头的远程地址。' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: '地址中不能包含账号或密码。' }
  }
  return { ok: true, url: trimmed }
}

export function connectorSignInFailureWords(code: BotToolSignInFailure): string {
  switch (code) {
    case 'unsupported':
      return '暂不支持该服务的登录方式。'
    case 'unavailable':
      return '无法连接到该服务，请检查地址和网络后重试。'
    case 'no-tool':
      return '该工具已被移除，请重新添加。'
    case 'desktop-only':
      return '请在本机电脑上完成浏览器登录。'
    case 'denied':
      return '未获得授权，已取消连接。'
    case 'expired':
      return '登录已超时，请重试。'
    case 'cancelled':
      return '已取消登录。'
    case 'issuer-mismatch':
    case 'refused':
    case 'superseded':
      return '登录未完成，请重试。'
  }
}

export function connectorErrorWords(error: unknown): string {
  if (error instanceof RuntimeRpcCallError) {
    switch (error.code) {
      case 'mcp_server_name_taken':
        return '已有同名工具，请更换名称后重试。'
      case 'mcp_server_gone':
        return '该工具已断开或不存在。'
      case 'mcp_server_no_sign_in':
        return '该工具无需浏览器登录。'
      case 'mcp_servers_off':
      case 'mcp_servers_not_yet':
        return '当前版本暂不支持此操作。'
      default:
        break
    }
  }
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  if (/plan.?limit|quota|usage.?limit|\b402\b/i.test(message)) {
    return '该服务的调用额度已用完，请等待额度重置或升级套餐后重试。'
  }
  if (/rate.?limit|too many requests|\b429\b/i.test(message)) {
    return '当前请求过于频繁，请稍后再试。'
  }
  if (/unauthorized|invalid.*token|expired|\b401\b/i.test(message)) {
    return '登录已过期或失效，请重新登录。'
  }
  if (/isn.?t supported yet/i.test(message)) {
    return '暂不支持该服务的登录方式。'
  }
  if (/can.?t reach|timed? ?out|econnrefused|enotfound|network|fetch failed/i.test(message)) {
    return '无法连接到该服务，请检查网络或代理设置后重试。'
  }
  if (/already has a server named|already exists/i.test(message)) {
    return '已有同名工具，请更换名称后重试。'
  }
  if (/no system keyring|can.?t lock saved/i.test(message)) {
    return '当前系统无法安全保存登录信息，未能连接。'
  }
  if (/valid server name|valid url|http or https/i.test(message)) {
    return '名称或地址格式不正确，请检查后重试。'
  }
  return formatLumaErrorWords(error)
}
