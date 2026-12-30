// Pure helpers for grouping DSH models by service/provider and displaying selected DSH models cleanly.
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { parseDshModelTuple } from '../../../../shared/agent-session/options/model-catalog/dsh-model-id'
import type { LumaModelService } from '../../../../shared/luma/luma-contract'
import { modelName } from './model-name'

export const DEEPSEEK_OFFICIAL_PROVIDER = 'deepseek-official'

export type DshModelChoice = { id: string; label: string }
export type DshModelGroup = {
  provider: string
  name: string
  isDeepSeek: boolean
  models: DshModelChoice[]
}

export type DshSelectionDisplay = {
  shown: string
  /** The model alone, without the service it is from. */
  name: string
  warning: string | null
  isDeepSeek: boolean
  unavailable: boolean
}

function shortTail(modelId: string): string {
  const slash = modelId.lastIndexOf('/')
  const tail = slash !== -1 ? modelId.slice(slash + 1).trim() : modelId.trim()
  return tail || modelId
}

export function dshWireId(provider: string, modelId: string): string {
  return JSON.stringify([provider, modelId])
}

export function groupDshModels(
  catalogModels: readonly AgentSessionModelOption[],
  services: readonly LumaModelService[]
): {
  deepseekModels: DshModelChoice[]
  serviceGroups: DshModelGroup[]
  otherGroups: DshModelGroup[]
} {
  const deepseekModels: DshModelChoice[] = []
  const byProvider = new Map<string, AgentSessionModelOption[]>()

  for (const option of catalogModels) {
    const tuple = parseDshModelTuple(option.id)
    const provider = tuple ? tuple[0] : DEEPSEEK_OFFICIAL_PROVIDER
    if (provider === DEEPSEEK_OFFICIAL_PROVIDER) {
      deepseekModels.push({ id: option.id, label: modelName('dsh', option.id, option.label) })
      continue
    }
    const list = byProvider.get(provider) ?? []
    list.push(option)
    byProvider.set(provider, list)
  }

  const knownProviders = new Set<string>()
  const serviceGroups: DshModelGroup[] = []
  for (const service of services) {
    knownProviders.add(service.id)
    if (!service.hasKey || service.models.length === 0) {
      continue
    }
    const seen = new Set<string>()
    const models: DshModelChoice[] = []
    for (const item of service.models) {
      const id = dshWireId(service.id, item.id)
      if (seen.has(id)) {
        continue
      }
      seen.add(id)
      models.push({ id, label: item.name || shortTail(item.id) })
    }
    for (const option of byProvider.get(service.id) ?? []) {
      if (seen.has(option.id)) {
        continue
      }
      seen.add(option.id)
      const tuple = parseDshModelTuple(option.id)
      models.push({ id: option.id, label: option.label || shortTail(tuple?.[1] ?? option.id) })
    }
    serviceGroups.push({
      provider: service.id,
      name: service.name,
      isDeepSeek: false,
      models
    })
  }

  const otherGroups: DshModelGroup[] = []
  for (const [provider, options] of byProvider) {
    if (knownProviders.has(provider)) {
      continue
    }
    otherGroups.push({
      provider,
      name: provider,
      isDeepSeek: false,
      models: options.map((option) => {
        const tuple = parseDshModelTuple(option.id)
        return { id: option.id, label: option.label || shortTail(tuple?.[1] ?? option.id) }
      })
    })
  }

  return { deepseekModels, serviceGroups, otherGroups }
}

export function describeDshSelection(
  model: string | undefined,
  catalogModels: readonly AgentSessionModelOption[],
  services: readonly LumaModelService[],
  deepseekKeyed: boolean
): DshSelectionDisplay {
  const usableService = services.find((service) => service.hasKey && service.models.length > 0)
  if (!model) {
    if (deepseekKeyed) {
      return { shown: 'DeepSeek 自动', name: '自动', warning: null, isDeepSeek: true, unavailable: false }
    }
    if (usableService) {
      return {
        shown: `${usableService.name} 自动`,
        name: '自动',
        warning: null,
        isDeepSeek: false,
        unavailable: false
      }
    }
    return { shown: 'DeepSeek 自动', name: '自动', warning: '未填写密钥', isDeepSeek: true, unavailable: true }
  }

  const tuple = parseDshModelTuple(model)
  if (!tuple || tuple[0] === DEEPSEEK_OFFICIAL_PROVIDER) {
    const found = catalogModels.find((item) => item.id === model)
    const shown = `DeepSeek ${modelName('dsh', model, found?.label)}`
    return deepseekKeyed
      ? { shown, name: shown, warning: null, isDeepSeek: true, unavailable: false }
      : { shown, name: shown, warning: '未填写密钥', isDeepSeek: true, unavailable: true }
  }

  const [provider, rawModelId] = tuple
  const service = services.find((item) => item.id === provider)
  const foundCatalog = catalogModels.find((item) => item.id === model)
  if (service && service.hasKey) {
    const foundServiceModel = service.models.find((item) => item.id === rawModelId)
    const displayName = foundServiceModel?.name || foundCatalog?.label || shortTail(rawModelId)
    const available = Boolean(foundServiceModel || foundCatalog)
    return {
      shown: `${service.name} ${displayName}`,
      name: displayName,
      warning: available ? null : '模型不可用',
      isDeepSeek: false,
      unavailable: !available
    }
  }

  if (!service && foundCatalog) {
    const name = foundCatalog.label || shortTail(rawModelId)
    return {
      shown: `${provider} ${name}`,
      name,
      warning: null,
      isDeepSeek: false,
      unavailable: false
    }
  }

  const prefix = service ? `${service.name} ` : ''
  return {
    shown: `${prefix}${shortTail(rawModelId)}`,
    name: shortTail(rawModelId),
    warning: '模型不可用',
    isDeepSeek: false,
    unavailable: true
  }
}
