// 功能栏上有什么。每一个都通向真实的内容；以后加一项，在这里加一行。
import type { LumaIconName } from '../icons'
import type { LumaPage } from '../state/view'

type NavItem = {
  name: string
  icon: LumaIconName
  page: LumaPage
  /** What else a search for this page might say. */
  words: string
}

export const NAV_TOP: readonly NavItem[] = [
  { name: '对话', icon: 'chat', page: { kind: 'chat' }, words: '' },
  { name: '资产', icon: 'box', page: { kind: 'assets' }, words: '资产 文件 做好的 表格 文档 图片 视频 工具' },
  { name: '定时任务', icon: 'clock', page: { kind: 'timers' }, words: '提醒 每天 每周 时间' },
  { name: '连接', icon: 'plug', page: { kind: 'links' }, words: '账号 模型 登录 额度 ChatGPT Antigravity Google DeepSeek 密钥 工具' }
]
export const NAV_FOOT: readonly NavItem[] = [
  { name: '用量', icon: 'bars', page: { kind: 'usage' }, words: '余额 花了多少 token 额度' },
  { name: '设置', icon: 'gear', page: { kind: 'settings', tab: 'look' }, words: '' },
  { name: '我', icon: 'user', page: { kind: 'me' }, words: '备份 恢复 数据 文件夹' }
]

export const isNavOn = ({ page }: NavItem, now: LumaPage): boolean => page.kind === now.kind
