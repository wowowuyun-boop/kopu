// The log in words the owner can read. What is saved is the rows themselves; nothing is added to them here.
import { clock } from '../chat/failure-words'

type Row = Record<string, unknown>
const PAGES: Record<string, string> = { chat: '对话', settings: '设置', links: '连接', timers: '定时任务', usage: '用量', me: '我', assets: '资产' }
const TOOLS: Record<string, string> = { read: '读取文件', write: '修改文件', command: '运行命令', web: '网络访问', other: '其他工具' }
const STATES: Record<string, string> = {
  success: '已完成', completed: '已完成', failure: '失败', failed: '失败', interrupted: '已中断', cancellation: '已停止', cancelled: '未回答', pending: '等待回答', resolved: '已回答', superseded: '已被新消息替代', running: '正在处理'
}
const ANSWERS: Record<string, string> = { allow_once: '仅允许一次', allow_always: '始终允许', reject_once: '拒绝', reject_always: '始终拒绝' }
const AGENTS: Record<string, string> = { dsh: 'DeepSeek', codex: 'ChatGPT', antigravity: 'Antigravity', claude: 'Claude Code' }
const PLACES: Record<string, string> = { runtime: '后台', page: '界面', window: '窗口', startup: '启动' }

const word = (words: Record<string, string>, value: unknown, other: string): string => (typeof value === 'string' && words[value]) || other
const seconds = (ms: unknown): string | null => (typeof ms === 'number' ? `${(ms / 1000).toFixed(1)} 秒` : null)
const said = (...parts: (string | null | false | undefined)[]): string => parts.filter(Boolean).join('，')

export function logWords(row: Row): string {
  switch (row.event) {
    case 'startup':
      return said(`启动耗时 ${seconds(row.ms) ?? '？'}`, `版本 ${String(row.version)}`, String(row.os))
    case 'turn':
      return said(
        `${word(AGENTS, row.provider, '模型')}回复：${word(STATES, row.state, '状态未知')}`,
        row.model !== 'automatic' && row.model !== 'other' && `模型 ${String(row.model)}`,
        seconds(row.firstMs) && `${seconds(row.firstMs)}首次响应`,
        seconds(row.ms) && `总耗时 ${seconds(row.ms)}`,
        typeof row.tokens === 'number' && `${row.tokens} token`,
        typeof row.reason === 'string' && `原因 ${row.reason}`
      )
    case 'tool':
      return said(`${word(TOOLS, row.tool, '其他工具')} ${String(row.times ?? 1)} 次`, word(STATES, row.state, '状态未知'))
    case 'approval':
    case 'question':
      return said(row.event === 'approval' ? '权限确认' : '提问', word(STATES, row.state, '未知'), word(ANSWERS, row.answer, '') && `已选择「${word(ANSWERS, row.answer, '')}」`, typeof row.choice === 'number' && !(typeof row.answer === 'string' && row.answer in ANSWERS) && `已选择第 ${row.choice} 个`)
    case 'download':
      return said(`下载 ${word(AGENTS, row.provider, '模型')} 所需程序：${word({ success: '已安装', failed: '失败', cancelled: '已取消' }, row.state, '状态未知')}`, seconds(row.ms) && `使用 ${seconds(row.ms)}`)
    case 'sign-in':
      return said(
        `${word(AGENTS, row.provider, '账号')}登录${row.state === 'expired' ? '超时' : '失败'}`,
        typeof row.exitCode === 'number' && `退出码 ${row.exitCode}`,
        typeof row.detail === 'string' && row.detail && `原因：${row.detail}`
      )
    case 'feature':
      return `打开${word(PAGES, row.step, '页面')}`
    default:
      return said(`${word(PLACES, row.step, '程序')}出错`, row.error !== 'unknown' && String(row.error), row.code !== undefined && row.code !== 'unknown' && String(row.code))
  }
}

/** Newest first, with the time each was written. */
export function logLines(text: string): string[] {
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Row)
    .map((row) => (typeof row.at === 'number' ? `${clock(row.at)}　${logWords(row)}` : logWords(row)))
    .toReversed()
}
