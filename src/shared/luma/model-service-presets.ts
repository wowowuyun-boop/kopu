// Built-in model service presets shared between main-process storage and the Lumako UI.

export type LumaModelServicePresetId = 'siliconflow' | 'zhipu' | 'kimi' | 'qwen'

export type LumaModelServicePreset = {
  readonly id: LumaModelServicePresetId
  readonly name: string
  readonly baseUrl: string
}

export const LUMA_MODEL_SERVICE_PRESETS: readonly LumaModelServicePreset[] = [
  { id: 'siliconflow', name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1' },
  { id: 'zhipu', name: '智谱', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' },
  { id: 'kimi', name: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1' },
  { id: 'qwen', name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' }
] as const

export const LUMA_MAX_SERVICE_MODELS = 30

export function findModelServicePreset(id: string): LumaModelServicePreset | undefined {
  return LUMA_MODEL_SERVICE_PRESETS.find((preset) => preset.id === id)
}
