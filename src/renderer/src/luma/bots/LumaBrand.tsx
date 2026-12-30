// 各家自己的图标，放在名字左边。只是装饰：名字已经写着，不再念一遍。
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import type { BotAgent } from '../../../../shared/bot-types'

/** A plain letter: Claude's own mark is not ours to draw. */
const LetterC = (): React.JSX.Element => (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round">
    <path d="M19.4 5.7a9.700 9.700 0 1 0 0 12.600" />
  </svg>
)

/** Antigravity uses its own official icon from Orca's bundled agent icons. */
export const LumaBrand = ({ agent }: { agent: BotAgent }): React.JSX.Element => (
  <i className="lm-maker" aria-hidden>
    {agent === 'claude' ? <LetterC /> : <AgentIcon agent={agent} size={18} />}
  </i>
)
