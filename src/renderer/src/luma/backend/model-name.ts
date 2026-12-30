import type { BotAgent } from '../../../../shared/bot-types'
import { lumaAgentName } from './agent-names'

/** What to call a saved model while its account's list is not there. DeepSeek's ids are a pair, `["deepseek-official","deepseek-v4-pro"]`,
 *  and only the last of it is a name. */
function nameInId(id: string): string {
  try {
    const parts: unknown = JSON.parse(id)
    const last: unknown = Array.isArray(parts) ? parts.at(-1) : null
    return typeof last === 'string' && last ? last : id
  } catch {
    return id
  }
}

/** A model as shown under its account's name, which it does not say again: `DeepSeek-V4.1-Flash` → `V4.1 Flash`. */
export function modelName(agent: BotAgent, id: string, label?: string): string {
  const name = label || nameInId(id)
  const company = lumaAgentName(agent).toLowerCase()
  const rest = name.toLowerCase().startsWith(company) ? name.slice(company.length).replace(/^[-_\s]+/, '') : ''
  return rest
    ? rest
        .split(/[-_\s]+/)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ')
    : // ChatGPT lists some of its own as `GPT-6.1 Terra` and the rest as `GPT-6.1-Sol`.
      name.replace(/^(GPT-[\d.]+)-(?=[A-Z])/, '$1 ')
}
