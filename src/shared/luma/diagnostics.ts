import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const DiagnosticAction = lazyZodSchema(() => z.object({
  action: z.enum(['view', 'on', 'off', 'clear', 'export']),
  note: z.string().max(300).optional(),
  revision: z.string().max(64).optional()
}))
export type DiagnosticView = { enabled: boolean; text: string; revision: string; folder: string | null; totals: Record<string, number> }
export const NetworkAction = lazyZodSchema(() => z.object({ value: z.string().max(240).optional() }))
export const FeatureAction = lazyZodSchema(() => z.object({
  step: z.enum(['chat', 'settings', 'links', 'timers', 'usage', 'me', 'assets', 'window'])
}))
/** What went wrong in the window. Only its kind and places in our own files are kept (luma-diagnostics.ts). */
export const FaultReport = lazyZodSchema(() => z.object({
  name: z.string().max(80).optional(),
  stack: z.string().max(20_000).optional()
}))
export type NetworkView = { available: boolean; value: string }
