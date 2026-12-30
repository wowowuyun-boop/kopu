// Third-party model services configured for DSH (@deepseek-ai/dsh-llm-pi-ai/provider).
// Keys live only in <home>/.dsh/.credentials.yaml and never enter logs, errors, cordis.patch.yml, or RPC results.
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseDocument } from 'yaml'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import {
  findModelServicePreset,
  LUMA_MAX_SERVICE_MODELS,
  type LumaModelServicePresetId
} from '../../shared/luma/model-service-presets'
import { normalizeModelServiceUrl } from '../../shared/luma/model-service-url'
import { writeOwnerOnlyFileDurable } from '../filesystem/owner-only-durable-file-write'
import {
  applyManagedServicesBlock,
  buildManagedServicesBlock,
  ensureValidPatchYaml,
  findServicesRegion,
  parseServicesFromRows,
  parseServicesInRegion,
  patchPath,
  readValidatedPatch,
  stripExternalServiceEntries,
  type StoredModelService
} from './luma-model-service-patch'
import {
  fetchModelsFromService,
  isChatModelId,
  shortModelDisplayName,
  type LumaModelServiceModel,
  type ModelServiceFetch
} from './luma-model-service-probe'
import { LumaError } from './luma-store'

export { isChatModelId, type LumaModelServiceModel, type ModelServiceFetch }

export type LumaModelService = {
  id: string
  name: string
  baseUrl: string
  models: LumaModelServiceModel[]
  hasKey: boolean
}

export type ProbeModelServiceInput = {
  id?: string | undefined
  baseUrl: string
  key?: string | undefined
}

export type SaveModelServiceInput = {
  id?: string | undefined
  preset?: LumaModelServicePresetId | 'custom' | undefined
  name: string
  baseUrl: string
  key?: string | undefined
  models: LumaModelServiceModel[]
}

const DEEPSEEK_KEY_NAME = 'DEEPSEEK_API_KEY'
const credentialsPath = (home: string): string => join(home, '.dsh', '.credentials.yaml')

export function apiKeyEnvForService(serviceId: string): string {
  const token = serviceId
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return `LUMAKO_SERVICE_${token || 'CUSTOM'}_KEY`
}

function isValidServiceId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,39}$/.test(id) && id !== 'deepseek-official'
}

function requireValidUrl(raw: string): string {
  const normalized = normalizeModelServiceUrl(raw)
  if (!normalized) {
    throw new LumaError(
      'service_url',
      '服务地址无效，仅支持 https 地址或本机 localhost / 127.0.0.1 的 http 地址，且不能包含账号密码、查询参数或 #。'
    )
  }
  return normalized
}

/** A saved key goes only where it was put in for: another address asks for it again. */
function keyFor(
  credentials: ReturnType<typeof parseDocument>,
  service: StoredModelService | undefined,
  url: string
): string | null {
  return service && normalizeModelServiceUrl(service.baseUrl) === url
    ? readRefKey(credentials, service.apiKeyEnv)
    : null
}

function sanitizeKey(raw: string): string {
  const key = raw.trim()
  if (!key) {
    throw new LumaError('service_key', '请填写密钥。')
  }
  if (/[\r\n\0]/.test(key)) {
    throw new LumaError('service_key', '密钥格式无效，请检查是否复制完整。')
  }
  return key
}

async function openCredentials(home: string): Promise<ReturnType<typeof parseDocument>> {
  let text = ''
  try {
    text = await readFile(credentialsPath(home), 'utf8')
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw new LumaError('key_file', '无法打开密钥文件，未做更改。请检查文件权限。')
    }
  }
  const document = parseDocument(text, { prettyErrors: false })
  if (document.errors.length > 0) {
    throw new LumaError('key_file', '密钥文件损坏，未做更改。请先修复文件。')
  }
  return document
}

function readRefKey(document: ReturnType<typeof parseDocument>, name: string): string | null {
  const value = document.getIn(['refs', name])
  return typeof value === 'string' && value.length > 0 ? value : null
}

function toPublicServices(
  services: readonly StoredModelService[],
  credentials: ReturnType<typeof parseDocument>
): LumaModelService[] {
  return services.map((service) => ({
    id: service.id,
    name: service.name,
    baseUrl: service.baseUrl,
    models: service.models.map((m) => ({ id: m.id, name: m.name })),
    hasKey: readRefKey(credentials, service.apiKeyEnv) !== null
  }))
}

function defaultTargetFor(
  services: readonly StoredModelService[],
  hasDeepSeekKey: boolean
): { provider: string; model: string } | null {
  if (hasDeepSeekKey) {
    return null
  }
  const first = services.find((service) => service.models.length > 0)
  return first?.models[0] ? { provider: first.id, model: first.models[0].id } : null
}

function resolveServiceId(
  input: SaveModelServiceInput,
  existingIds: ReadonlySet<string>
): string {
  if (input.id) {
    const trimmed = input.id.trim()
    if (!isValidServiceId(trimmed)) {
      throw new LumaError('service_id', '模型服务标识无效。')
    }
    return trimmed
  }
  if (input.preset && input.preset !== 'custom') {
    const preset = findModelServicePreset(input.preset)
    if (!preset) {
      throw new LumaError('service_preset', '未知的模型服务预设。')
    }
    return preset.id
  }
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = `custom-${randomBytes(4).toString('hex')}`
    if (!existingIds.has(candidate)) {
      return candidate
    }
  }
  throw new LumaError('service_id', '无法生成服务标识，请重试。')
}

function normalizeSelectedModels(raw: readonly LumaModelServiceModel[]): LumaModelServiceModel[] {
  const unique: LumaModelServiceModel[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const id = item.id.trim()
    if (!id || seen.has(id)) {
      continue
    }
    seen.add(id)
    unique.push({ id, name: shortModelDisplayName(id, item.name) })
  }
  if (unique.length === 0) {
    throw new LumaError('service_models', '请至少勾选一个模型。')
  }
  if (unique.length > LUMA_MAX_SERVICE_MODELS) {
    throw new LumaError('service_models', `每个服务最多勾选 ${LUMA_MAX_SERVICE_MODELS} 个模型。`)
  }
  return unique
}

export async function listModelServices(home: string): Promise<LumaModelService[]> {
  const [credentials, patch] = await Promise.all([openCredentials(home), readValidatedPatch(home)])
  return toPublicServices(parseServicesFromRows(patch.rows), credentials)
}

/** Whether anything answers for a Bot on DSH: DeepSeek's own key, or a service with its key and a model. */
export async function dshAnswers(home: string): Promise<boolean> {
  return (
    readRefKey(await openCredentials(home), DEEPSEEK_KEY_NAME) !== null ||
    (await listModelServices(home)).some(({ hasKey, models }) => hasKey && models.length > 0)
  )
}

export async function probeModelService(
  home: string,
  input: ProbeModelServiceInput,
  fetchFn?: ModelServiceFetch
): Promise<LumaModelServiceModel[]> {
  const normalizedUrl = requireValidUrl(input.baseUrl)
  let key = input.key?.trim() ? sanitizeKey(input.key) : ''
  if (!key && input.id) {
    const [credentials, patch] = await Promise.all([openCredentials(home), readValidatedPatch(home)])
    const existing = parseServicesFromRows(patch.rows).find((service) => service.id === input.id)
    key = keyFor(credentials, existing, normalizedUrl) ?? ''
  }
  if (!key) {
    throw new LumaError('service_key', '请填写密钥。')
  }
  return fetchModelsFromService(normalizedUrl, key, fetchFn)
}

export async function saveModelService(
  home: string,
  input: SaveModelServiceInput,
  fetchFn?: ModelServiceFetch
): Promise<LumaModelService[]> {
  const preset =
    input.preset && input.preset !== 'custom' ? findModelServicePreset(input.preset) : undefined
  const name = (preset ? preset.name : input.name).trim()
  if (!name || name.length > 40) {
    throw new LumaError('service_name', '请填写 1 到 40 个字的服务名称。')
  }
  const normalizedUrl = requireValidUrl(preset ? preset.baseUrl : input.baseUrl)
  const selectedModels = normalizeSelectedModels(input.models)

  const [credentials, patch] = await Promise.all([openCredentials(home), readValidatedPatch(home)])
  const allExisting = parseServicesFromRows(patch.rows)
  const serviceId = resolveServiceId(input, new Set(allExisting.map((s) => s.id)))
  const existing = allExisting.find((service) => service.id === serviceId)
  const apiKeyEnv = existing?.apiKeyEnv ?? apiKeyEnvForService(serviceId)

  const newKey = input.key?.trim() ? sanitizeKey(input.key) : null
  const effectiveKey = newKey ?? keyFor(credentials, existing, normalizedUrl)
  if (!effectiveKey) {
    throw new LumaError('service_key', '请填写密钥。')
  }

  await fetchModelsFromService(normalizedUrl, effectiveKey, fetchFn)

  const updated: StoredModelService = {
    id: serviceId,
    name,
    baseUrl: normalizedUrl,
    apiKeyEnv,
    models: selectedModels
  }
  const baseText = stripExternalServiceEntries(patch.text, serviceId)
  const managedBefore = parseServicesInRegion(baseText)
  const managedNext = managedBefore.some((s) => s.id === serviceId)
    ? managedBefore.map((s) => (s.id === serviceId ? updated : s))
    : [...managedBefore, updated]
  const externalServices = allExisting.filter(
    (s) => s.id !== serviceId && !managedBefore.some((m) => m.id === s.id)
  )
  const combined = [...externalServices, ...managedNext]
  const hasDeepSeekKey = readRefKey(credentials, DEEPSEEK_KEY_NAME) !== null
  const block = buildManagedServicesBlock(managedNext, defaultTargetFor(combined, hasDeepSeekKey))
  const nextPatchText = applyManagedServicesBlock(baseText, block)
  ensureValidPatchYaml(nextPatchText)

  if (newKey !== null) {
    if (credentials.get('version') === undefined) {
      credentials.set('version', 1)
    }
    credentials.setIn(['refs', apiKeyEnv], newKey)
    await writeOwnerOnlyFileDurable(credentialsPath(home), credentials.toString())
  }
  await writeOwnerOnlyFileDurable(patchPath(home), nextPatchText)

  return toPublicServices(combined, credentials)
}

export async function removeModelService(
  home: string,
  serviceId: string
): Promise<LumaModelService[]> {
  const id = serviceId.trim()
  if (!isValidServiceId(id)) {
    throw new LumaError('service_id', '模型服务标识无效。')
  }
  const [credentials, patch] = await Promise.all([openCredentials(home), readValidatedPatch(home)])
  const allExisting = parseServicesFromRows(patch.rows)
  const target = allExisting.find((service) => service.id === id)
  const apiKeyEnv = target?.apiKeyEnv ?? apiKeyEnvForService(id)

  const baseText = stripExternalServiceEntries(patch.text, id)
  const managedBefore = parseServicesInRegion(baseText)
  const managedNext = managedBefore.filter((service) => service.id !== id)
  const externalServices = allExisting.filter(
    (s) => s.id !== id && !managedBefore.some((m) => m.id === s.id)
  )
  const combined = [...externalServices, ...managedNext]
  const hasDeepSeekKey = readRefKey(credentials, DEEPSEEK_KEY_NAME) !== null
  const block = buildManagedServicesBlock(managedNext, defaultTargetFor(combined, hasDeepSeekKey))
  const nextPatchText = applyManagedServicesBlock(baseText, block)
  ensureValidPatchYaml(nextPatchText)

  // A row changed by hand may name another key, such as DeepSeek's own: that one is not ours to delete.
  if (apiKeyEnv.startsWith('LUMAKO_SERVICE_') && credentials.hasIn(['refs', apiKeyEnv])) {
    credentials.deleteIn(['refs', apiKeyEnv])
    await writeOwnerOnlyFileDurable(credentialsPath(home), credentials.toString())
  }
  if (patch.exists && nextPatchText !== patch.text) {
    await writeOwnerOnlyFileDurable(patchPath(home), nextPatchText)
  }

  return toPublicServices(combined, credentials)
}

/** Writes the saved services again as this version would, keys and all left where they are. True when that changed anything. */
export async function syncManagedServices(home: string): Promise<boolean> {
  const [credentials, patch] = await Promise.all([openCredentials(home), readValidatedPatch(home)])
  if (!patch.exists || !findServicesRegion(patch.text)) {
    return false
  }
  const allExisting = parseServicesFromRows(patch.rows)
  const managed = parseServicesInRegion(patch.text)
  const hasDeepSeekKey = readRefKey(credentials, DEEPSEEK_KEY_NAME) !== null
  const block = buildManagedServicesBlock(managed, defaultTargetFor(allExisting, hasDeepSeekKey))
  const nextPatchText = applyManagedServicesBlock(patch.text, block)
  if (nextPatchText === patch.text) {
    return false
  }
  ensureValidPatchYaml(nextPatchText)
  await writeOwnerOnlyFileDurable(patchPath(home), nextPatchText)
  return true
}
