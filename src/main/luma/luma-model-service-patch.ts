// Marker-delimited YAML patch helpers for Lumako third-party model services in <home>/.dsh/cordis.patch.yml.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseDocument, stringify as stringifyYaml } from 'yaml'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { triedServiceModel } from '../../shared/luma/model-service-efforts'
import { isDshPatchFileUnappendable } from '../dsh/dsh-home-patch'
import { shortModelDisplayName, type LumaModelServiceModel } from './luma-model-service-probe'
import { LumaError } from './luma-store'

export type { LumaModelServiceModel }
export type StoredModelService = {
  id: string
  name: string
  baseUrl: string
  apiKeyEnv: string
  models: LumaModelServiceModel[]
}

const DSH_PI_AI_PROVIDER_PLUGIN = '@deepseek-ai/dsh-llm-pi-ai/provider'
const SERVICE_ID_PREFIX = 'lumako-service-'
const AGENT_DEFAULT_MODEL_ID = 'agent-default-model'
const DEFAULT_CONTEXT_WINDOW = 128000
const DEFAULT_MAX_TOKENS = 8000
const EMPTY_FLOW_SEQUENCE = '[]'

export const LUMAKO_SERVICES_START_MARKER =
  '# >>> lumako-model-services (managed by Lumako; do not edit) >>>'
export const LUMAKO_SERVICES_END_MARKER = '# <<< lumako-model-services <<<'

type MarkerRegion = { startLine: number; endLine: number }

export const patchPath = (home: string): string => join(home, '.dsh', 'cordis.patch.yml')

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function findServicesRegion(text: string): MarkerRegion | null {
  let startLine = -1
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i]!.trim()
    if (trimmed === LUMAKO_SERVICES_START_MARKER) {
      startLine = i
    } else if (trimmed === LUMAKO_SERVICES_END_MARKER && startLine !== -1) {
      return { startLine, endLine: i }
    }
  }
  return null
}

const isBlank = (line: string): boolean => line.trim().length === 0
const isComment = (line: string): boolean => line.trim().startsWith('#')

function withoutTrailingComment(line: string): string {
  const hash = line.indexOf('#')
  return (hash === -1 ? line : line.slice(0, hash)).trim()
}

function isEmptyFlowDocument(lines: readonly string[]): boolean {
  const body = lines.filter((line) => !isBlank(line) && !isComment(line))
  return body.length === 1 && withoutTrailingComment(body[0]!) === EMPTY_FLOW_SEQUENCE
}

function withoutTrailingBlanks(lines: readonly string[]): readonly string[] {
  let end = lines.length - 1
  while (end >= 0 && isBlank(lines[end]!)) {
    end -= 1
  }
  return lines.slice(0, end + 1)
}

function joinPreservingTrailingNewline(lines: readonly string[]): string {
  const text = lines.join('\n')
  return text.endsWith('\n') || text.length === 0 ? text : `${text}\n`
}

export async function readValidatedPatch(
  home: string
): Promise<{ exists: boolean; text: string; rows: unknown[] }> {
  let text = ''
  let exists = true
  try {
    text = await readFile(patchPath(home), 'utf8')
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw new LumaError('patch_file', '无法打开模型配置文件，未做更改。请检查文件权限。')
    }
    exists = false
  }
  if (!text.trim()) {
    return { exists, text, rows: [] }
  }
  if (isDshPatchFileUnappendable(text)) {
    throw new LumaError('patch_file', '模型配置文件格式不受支持，未做更改。请改为标准 YAML 列表格式。')
  }
  const document = parseDocument(text, { prettyErrors: false })
  if (document.errors.length > 0) {
    throw new LumaError('patch_file', '模型配置文件损坏，未做更改。请先修复文件。')
  }
  const parsed: unknown = document.toJS()
  if (parsed != null && !Array.isArray(parsed)) {
    throw new LumaError('patch_file', '模型配置文件格式无效，未做更改。请先修复文件。')
  }
  return { exists, text, rows: Array.isArray(parsed) ? parsed : [] }
}

export function parseServicesFromRows(rows: readonly unknown[]): StoredModelService[] {
  const result: StoredModelService[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (!isRecord(row) || !Array.isArray(row.insert)) {
      continue
    }
    for (const inserted of row.insert) {
      if (
        !isRecord(inserted) ||
        typeof inserted.id !== 'string' ||
        !inserted.id.startsWith(SERVICE_ID_PREFIX) ||
        inserted.name !== DSH_PI_AI_PROVIDER_PLUGIN ||
        !isRecord(inserted.config)
      ) {
        continue
      }
      const cfg = inserted.config
      const provider = typeof cfg.provider === 'string' ? cfg.provider.trim() : ''
      const displayName = typeof cfg.displayName === 'string' ? cfg.displayName.trim() : ''
      const baseURL = typeof cfg.baseURL === 'string' ? cfg.baseURL.trim() : ''
      const apiKeyEnv = typeof cfg.apiKeyEnv === 'string' ? cfg.apiKeyEnv.trim() : ''
      if (!provider || !displayName || !baseURL || !apiKeyEnv || seen.has(provider)) {
        continue
      }
      const models: LumaModelServiceModel[] = []
      if (Array.isArray(cfg.models)) {
        for (const item of cfg.models) {
          if (!isRecord(item) || typeof item.id !== 'string' || !item.id.trim()) {
            continue
          }
          const modelId = item.id.trim()
          const modelName =
            typeof item.name === 'string' && item.name.trim()
              ? item.name.trim()
              : shortModelDisplayName(modelId)
          models.push({ id: modelId, name: modelName })
        }
      }
      seen.add(provider)
      result.push({ id: provider, name: displayName, baseUrl: baseURL, apiKeyEnv, models })
    }
  }
  return result
}

export function parseServicesInRegion(text: string): StoredModelService[] {
  const region = findServicesRegion(text)
  if (!region) {
    return []
  }
  const inner = text
    .split('\n')
    .slice(region.startLine + 1, region.endLine)
    .join('\n')
  if (!inner.trim()) {
    return []
  }
  const doc = parseDocument(inner, { prettyErrors: false })
  if (doc.errors.length > 0) {
    return []
  }
  const parsed: unknown = doc.toJS()
  return Array.isArray(parsed) ? parseServicesFromRows(parsed) : []
}

export function buildManagedServicesBlock(
  services: readonly StoredModelService[],
  defaultTarget: { provider: string; model: string } | null
): string[] {
  const entries: unknown[] = services.map((service) => ({
    insert: [
      {
        id: `${SERVICE_ID_PREFIX}${service.id}`,
        name: DSH_PI_AI_PROVIDER_PLUGIN,
        config: {
          provider: service.id,
          displayName: service.name,
          apiKeyEnv: service.apiKeyEnv,
          api: 'openai-completions',
          baseURL: service.baseUrl,
          defaultContextWindow: DEFAULT_CONTEXT_WINDOW,
          defaultMaxTokens: DEFAULT_MAX_TOKENS,
          models: service.models.map((m) => {
            const tried = triedServiceModel(service.baseUrl, m.id)
            return { id: m.id, name: m.name, ...(tried ? { contextWindow: tried.contextWindow, reasoningEfforts: tried.efforts } : {}) }
          })
        }
      }
    ]
  }))
  if (defaultTarget) {
    entries.push({
      id: AGENT_DEFAULT_MODEL_ID,
      config: {
        provider: defaultTarget.provider,
        model: defaultTarget.model
      }
    })
  }
  if (entries.length === 0) {
    return []
  }
  const rendered = stringifyYaml(entries, { lineWidth: 0 }).trimEnd().split('\n')
  return [LUMAKO_SERVICES_START_MARKER, ...rendered, LUMAKO_SERVICES_END_MARKER]
}

export function applyManagedServicesBlock(text: string, block: readonly string[]): string {
  const lines = text.split('\n')
  const region = findServicesRegion(text)
  if (block.length === 0) {
    if (!region) {
      return text
    }
    const kept = withoutTrailingBlanks([
      ...lines.slice(0, region.startLine),
      ...lines.slice(region.endLine + 1)
    ])
    const body = kept.every((line) => isBlank(line) || isComment(line))
      ? [...kept, EMPTY_FLOW_SEQUENCE]
      : kept
    return joinPreservingTrailingNewline(body)
  }
  if (region) {
    return joinPreservingTrailingNewline([
      ...lines.slice(0, region.startLine),
      ...block,
      ...lines.slice(region.endLine + 1)
    ])
  }
  const kept = isEmptyFlowDocument(lines)
    ? lines.map((line) =>
        withoutTrailingComment(line) === EMPTY_FLOW_SEQUENCE
          ? line.slice(line.indexOf(EMPTY_FLOW_SEQUENCE) + EMPTY_FLOW_SEQUENCE.length)
          : line
      )
    : lines
  return joinPreservingTrailingNewline([...withoutTrailingBlanks(kept), ...block])
}

function removeMatchingEntries(items: unknown[], serviceId: string): boolean {
  let changed = false
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const raw: unknown = (items[i] as { toJSON?: () => unknown })?.toJSON?.()
    if (!isRecord(raw)) {
      continue
    }
    if (raw.id === AGENT_DEFAULT_MODEL_ID && isRecord(raw.config) && raw.config.provider === serviceId) {
      items.splice(i, 1)
      changed = true
      continue
    }
    if (!Array.isArray(raw.insert)) {
      continue
    }
    if (!raw.insert.some((e) => isRecord(e) && e.id === `${SERVICE_ID_PREFIX}${serviceId}`)) {
      continue
    }
    if (raw.insert.length === 1) {
      items.splice(i, 1)
      changed = true
      continue
    }
    const insertSeq = (items[i] as { get?: (k: string) => { items?: unknown[] } }).get?.('insert')
    if (insertSeq && Array.isArray(insertSeq.items)) {
      for (let j = insertSeq.items.length - 1; j >= 0; j -= 1) {
        const inner: unknown = (insertSeq.items[j] as { toJSON?: () => unknown })?.toJSON?.()
        if (isRecord(inner) && inner.id === `${SERVICE_ID_PREFIX}${serviceId}`) {
          insertSeq.items.splice(j, 1)
          changed = true
        }
      }
    }
  }
  return changed
}

/** Removes any hand-written (outside marker region) entry for `serviceId` or an agent-default-model pointing to it. */
export function stripExternalServiceEntries(text: string, serviceId: string): string {
  const region = findServicesRegion(text)
  const lines = text.split('\n')
  const outsideText = (region ? [...lines.slice(0, region.startLine), ...lines.slice(region.endLine + 1)] : lines).join('\n')
  if (!outsideText.includes(`${SERVICE_ID_PREFIX}${serviceId}`) && !outsideText.includes(AGENT_DEFAULT_MODEL_ID)) {
    return text
  }
  const doc = parseDocument(outsideText, { prettyErrors: false })
  if (doc.errors.length > 0 || !doc.contents || !('items' in doc.contents) || !Array.isArray(doc.contents.items)) {
    return text
  }
  if (!removeMatchingEntries(doc.contents.items as unknown[], serviceId)) {
    return text
  }
  const rebuiltOutside = doc.toString()
  return region ? applyManagedServicesBlock(rebuiltOutside, lines.slice(region.startLine, region.endLine + 1)) : rebuiltOutside
}

export function ensureValidPatchYaml(text: string): void {
  if (!text.trim()) {
    return
  }
  const check = parseDocument(text, { prettyErrors: false })
  if (check.errors.length > 0) {
    throw new LumaError('patch_file', '模型配置生成失败，未做更改。')
  }
}
