// RPC schemas and types for Lumako third-party model services.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { LUMA_MAX_SERVICE_MODELS } from './model-service-presets'

export type LumaModelServiceModel = { id: string; name: string }

/** Public view of a configured model service; keys never cross the RPC boundary. */
export type LumaModelService = {
  id: string
  name: string
  baseUrl: string
  models: LumaModelServiceModel[]
  hasKey: boolean
}

export const LumaModelServiceProbe = lazyZodSchema(() =>
  z.object({
    id: z.string().trim().min(1).max(64).optional(),
    baseUrl: z.string().trim().min(1).max(500),
    key: z.string().max(500).optional()
  })
)

export const LumaModelServiceSave = lazyZodSchema(() =>
  z.object({
    id: z.string().trim().min(1).max(64).optional(),
    preset: z.enum(['siliconflow', 'zhipu', 'kimi', 'qwen', 'custom']).optional(),
    name: z.string().trim().min(1).max(40),
    baseUrl: z.string().trim().min(1).max(500),
    key: z.string().max(500).optional(),
    models: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(200),
          name: z.string().trim().min(1).max(200)
        })
      )
      .min(1)
      .max(LUMA_MAX_SERVICE_MODELS)
  })
)

export const LumaModelServiceRemove = lazyZodSchema(() =>
  z.object({
    id: z.string().trim().min(1).max(64)
  })
)
