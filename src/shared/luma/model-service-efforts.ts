// Which models of outside services can be told how hard to think, and how much they hold. Only ones tried against the service itself belong here:
// a level it does not know is refused, and one it ignores would be a setting that does nothing.
import { normalizeModelServiceUrl } from './model-service-url'

/** DSH's own level names, each with what the service is sent for it. DSH treats its `off` and "nothing picked" as one,
 *  so a service's `none` goes under `minimal`: under `off`, 自动 would stop the model from thinking. */
export type ServiceModelEfforts = Readonly<
  Partial<Record<'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max', string>>
>

const TRIED: readonly { baseUrl: string; model: string; efforts: ServiceModelEfforts; contextWindow: number }[] = [
  {
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'deepseek-ai/DeepSeek-V4.1-Flash',
    efforts: { minimal: 'none', low: 'low', medium: 'medium', high: 'high', max: 'max' },
    // As the service states it. Taken for less, a chat is summed up long before it is full.
    contextWindow: 1_000_000
  }
]

/** Null: nobody has tried this model at this address. */
export function triedServiceModel(baseUrl: string, model: string): { efforts: ServiceModelEfforts; contextWindow: number } | null {
  const url = normalizeModelServiceUrl(baseUrl)
  return TRIED.find((entry) => entry.baseUrl === url && entry.model === model) ?? null
}

/** What a level of DSH's stands for at the service, to name it by. */
export function effortSentFor(model: string, level: string): string {
  const efforts: Readonly<Record<string, string>> = TRIED.find((entry) => entry.model === model)?.efforts ?? {}
  return efforts[level] ?? level
}
