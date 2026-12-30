import type { BotAgent } from '../../../../shared/bot-types'

const NAMES: Partial<Record<BotAgent, string>> = {
  codex: 'ChatGPT',
  antigravity: 'Antigravity',
  claude: 'Claude Code',
  dsh: 'DeepSeek',
  grok: 'Grok',
  kimi: 'Kimi'
}

export const lumaAgentName = (agent: BotAgent): string => NAMES[agent] ?? agent
