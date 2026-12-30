import type { LumaIconName } from '../icons'
import type { LumaSettingsTab } from '../state/view'

/** `words`: what else a search for this page might say. */
export const SETTINGS_TABS: readonly {
  id: LumaSettingsTab
  name: string
  icon: LumaIconName
  words: string
}[] = [
  { id: 'look', name: '外观', icon: 'sun', words: '深色 浅色 主题 颜色 字号 聊天文字大小 对话字号 文字大小 切换手感 切换 bot 的手感 干脆 轻弹 Q 弹 切换动画 快速 标准 弹性 全屏 平滑光标 额度 用完 自动 接着做' },
  { id: 'permission', name: '权限', icon: 'shield', words: '先问我 逐项确认 不用问 批准 完全访问' },
  { id: 'logs', name: '日志', icon: 'info', words: '运行记录 导出 清空' },
  { id: 'about', name: '关于', icon: 'info', words: '版本 运行记录' }
]
