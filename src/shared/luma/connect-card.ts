// 对话里的「连接应用」卡片：哪些应用、怎么叫它们、卡片处在哪一步。
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type { AppSlug } from './composio'
import { GITHUB_MCP_URL } from './github'

/** `url`: the maker's own service. Without one it is behind Composio, by `slug`. */
type ConnectApp = { key: string; name: string; words: readonly string[] } & (
  | { url: string }
  | { slug: Exclude<AppSlug, 'github'> }
)

/** The keys are those of the connections page's rows (renderer/luma/pages/connection-entries.ts). */
export const CONNECT_APPS = [
  { key: 'notion', name: 'Notion', words: [], url: 'https://mcp.notion.com/mcp' },
  { key: 'feishu', name: '飞书', words: ['feishu', 'lark', '飞书文档'], url: 'https://mcp.feishu.cn/mcp' },
  { key: 'txdocs', name: '腾讯文档', words: ['tencent docs', 'qq文档'], url: 'https://docs.qq.com/openapi/mcp' },
  { key: 'dida', name: '滴答清单', words: ['dida', 'dida365', '滴答', 'ticktick'], url: 'https://mcp.dida365.com' },
  { key: 'canva', name: 'Canva', words: ['可画', 'canva可画'], url: 'https://mcp.canva.com/mcp' },
  { key: 'github', name: 'GitHub', words: [], url: GITHUB_MCP_URL },
  { key: 'gmail', name: 'Gmail', words: ['谷歌邮箱', 'google mail'], slug: 'gmail' },
  { key: 'googlecalendar', name: 'Google 日历', words: ['谷歌日历', 'google calendar'], slug: 'googlecalendar' },
  { key: 'googledrive', name: 'Google 云端硬盘', words: ['谷歌云盘', '谷歌硬盘', 'google 云盘', 'google drive'], slug: 'googledrive' },
  { key: 'outlook', name: 'Outlook', words: ['outlook 邮箱', '微软邮箱'], slug: 'outlook' },
  { key: 'slack', name: 'Slack', words: [], slug: 'slack' }
] as const satisfies readonly ConnectApp[]

const plain = (text: string): string => text.toLowerCase().replace(/[\s「」'"]+/g, '')

export function connectAppOf(said: string): ConnectApp | undefined {
  const wanted = plain(said)
  return CONNECT_APPS.find(({ key, name, words }) => [key, name, ...words].some((word) => plain(word) === wanted))
}

/**
 * `open`: the owner has not answered; what its button does goes by how the app stands now.
 * `replaced`: a newer card in the same or another chat asks the same for this Bot.
 */
export type LumaConnectStatus = 'open' | 'done' | 'declined' | 'replaced'
export type LumaConnectCard = { id: string; app: string; name: string; botId: string; status: LumaConnectStatus }

/** What the Bot hears. `usable`: no card, it can use the app now. */
export type LumaConnectOffer = { name: string; result: 'usable' | 'shown' | 'not-shown' }

const id = () => z.string().min(1).max(200)
export const LumaConnectAsk = lazyZodSchema(() =>
  z.object({ callerSessionId: id(), app: z.string().trim().min(1).max(60) })
)
export const LumaConnectRef = lazyZodSchema(() => z.object({ id: id() }))
export const LumaConnectAnswer = lazyZodSchema(() =>
  // `pressed`: done by the owner's press on this very card, not found connected some other way.
  z.object({ id: id(), answer: z.enum(['done', 'declined']), pressed: z.boolean().optional() })
)
