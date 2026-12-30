// Only list providers covered by Kopu approval.
import { useMemo } from 'react'
import { useBotAgentMenu, type BotAgentMenu } from '@/components/bots/use-bot-agent-choices'
import type { BotAgent } from '../../../../shared/bot-types'

export const LUMA_AGENTS: readonly BotAgent[] = ['codex', 'antigravity', 'dsh', 'claude']

export function useLumaAgentMenu(...given: Parameters<typeof useBotAgentMenu>): BotAgentMenu {
  const menu = useBotAgentMenu(...given)
  return useMemo(
    () => ({
      ...menu,
      choices: menu.choices.filter((agent) => LUMA_AGENTS.includes(agent)),
      defaultAgent: menu.defaultAgent && LUMA_AGENTS.includes(menu.defaultAgent) ? menu.defaultAgent : undefined
    }),
    [menu]
  )
}
