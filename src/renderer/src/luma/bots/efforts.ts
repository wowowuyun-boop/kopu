// 思考强度的档位和叫法：资料栏和输入框用同一份。
import { structuredModelEfforts } from '../../../../shared/agent-session/options/model-catalog/structured-agent-session-discovered-model'
import { parseDshModelTuple } from '../../../../shared/agent-session/options/model-catalog/dsh-model-id'
import { orderEffortLevels } from '../../../../shared/agent-session/options/view/effort-level-order'
import { effortSentFor } from '../../../../shared/luma/model-service-efforts'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'

/** DSH's own name for "whatever the provider does", which 自动 says already. */
const PROVIDER_DEFAULT = 'default'

const WORDS: Record<string, string> = {
  none: '无',
  off: '关',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
  ultra: '极致',
  persistent: '持续'
}

export type EffortChoice = { value: string; words: string }

/** The levels this model really has, and the one in use; `''` is 自动. */
export function effortsOf(
  models: readonly AgentSessionModelOption[],
  model: string | undefined,
  effort: string | undefined
): { choices: EffortChoice[]; value: string; shown: string } {
  const row = model ? models.find(({ id }) => id === model) : (models.find(({ isDefault }) => isDefault) ?? models[0])
  const picked = effort === PROVIDER_DEFAULT ? undefined : effort
  // What was saved stays readable until the account has said what this model has.
  const known = row ? row.effortsKnown !== false || row.efforts.length > 0 : models.length > 0
  const listed: readonly { value: string; label?: string }[] =
    !known && picked ? [{ value: picked }] : row ? structuredModelEfforts(row) : []
  const id = parseDshModelTuple(row?.id ?? model ?? '')?.[1] ?? ''
  const choices = orderEffortLevels(listed)
    .filter(({ value }) => value !== PROVIDER_DEFAULT)
    .map(({ value, label }) => ({ value, words: WORDS[effortSentFor(id, value)] ?? label ?? value }))
  const now = choices.find(({ value }) => value === picked)
  return { choices, value: now?.value ?? '', shown: now?.words ?? '自动' }
}

/** The level to go on with after another model is picked: the same one if that model has it, else 自动. */
export function effortAfter(
  models: readonly AgentSessionModelOption[],
  now: { agent: string | undefined; effort: string | undefined },
  next: { agent: string; model: string | undefined }
): string | undefined {
  const row = next.agent === now.agent && next.model ? models.find(({ id }) => id === next.model) : undefined
  return row && structuredModelEfforts(row).some(({ value }) => value === now.effort) ? now.effort : undefined
}
