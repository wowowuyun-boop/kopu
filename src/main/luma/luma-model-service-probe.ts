// Probing GET <baseUrl>/models for OpenAI-compatible chat models without leaking secrets.
import { readFetchResponseJsonWithinLimit } from '../../shared/network/fetch-response-body'
import { getMainHttpClient } from '../network/http-client'
import { LumaError } from './luma-store'

export type LumaModelServiceModel = { id: string; name: string }
export type ModelServiceFetch = (url: string, init?: RequestInit) => Promise<Response>

const PROBE_TIMEOUT_MS = 15_000
const PROBE_MAX_BYTES = 2 * 1024 * 1024

const NON_CHAT_SUBSTRING_RE =
  /(embedding|rerank|whisper|diffusion|cogview|cogvideo|wanx|cosyvoice|paraformer|sensevoice|moderation|transcribe|seedream|seedance|kolors|midjourney|ideogram|melotts|fish-speech|dall-e|bce-reranker)/i

const NON_CHAT_TOKEN_RE =
  /(^|[-_/.:])(embed|bge|ocr|tts|asr|image|images|video|videos|speech|audio|flux|wan2|t2v|i2v|t2i|i2i|realtime|sdxl|imagen|veo|sora|kling|vidu)($|[-_/.:\d])/i

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function isChatModelId(modelId: string): boolean {
  const trimmed = modelId.trim()
  return trimmed.length > 0 && !NON_CHAT_SUBSTRING_RE.test(trimmed) && !NON_CHAT_TOKEN_RE.test(trimmed)
}

export function shortModelDisplayName(modelId: string, explicitName?: string): string {
  const named = explicitName?.trim()
  if (named) {
    return named
  }
  const slash = modelId.lastIndexOf('/')
  const tail = slash !== -1 ? modelId.slice(slash + 1).trim() : modelId.trim()
  return tail || modelId.trim()
}

export async function fetchModelsFromService(
  normalizedBaseUrl: string,
  key: string,
  fetchFn: ModelServiceFetch = (url, init) => getMainHttpClient().fetch(url, init)
): Promise<LumaModelServiceModel[]> {
  const timeout = AbortSignal.timeout(PROBE_TIMEOUT_MS)
  let response: Response
  try {
    response = await fetchFn(`${normalizedBaseUrl}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json'
      },
      redirect: 'error',
      credentials: 'omit',
      signal: timeout
    })
  } catch {
    throw new LumaError('service_network', '无法连接服务，请检查地址和网络后重试。')
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    if (response.status === 401 || response.status === 403) {
      throw new LumaError('service_key', '密钥无效，请检查是否复制完整。')
    }
    if (response.status >= 500 || (response.status >= 300 && response.status < 400)) {
      throw new LumaError('service_network', '无法连接服务，请稍后重试。')
    }
    throw new LumaError('service_format', '该地址不是兼容的模型服务。')
  }
  let payload: unknown
  try {
    payload = await readFetchResponseJsonWithinLimit<unknown>(response, PROBE_MAX_BYTES)
  } catch {
    throw timeout.aborted
      ? new LumaError('service_network', '无法连接服务，请求超时。')
      : new LumaError('service_format', '该地址不是兼容的模型服务。')
  }
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new LumaError('service_format', '该地址不是兼容的模型服务。')
  }
  const models: LumaModelServiceModel[] = []
  const seen = new Set<string>()
  let validRawEntries = 0
  for (const item of payload.data) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id.trim()) {
      continue
    }
    validRawEntries += 1
    const modelId = item.id.trim()
    if (seen.has(modelId) || !isChatModelId(modelId)) {
      continue
    }
    seen.add(modelId)
    const explicitName = typeof item.name === 'string' ? item.name : undefined
    models.push({ id: modelId, name: shortModelDisplayName(modelId, explicitName) })
  }
  if (payload.data.length > 0 && validRawEntries === 0) {
    throw new LumaError('service_format', '该地址不是兼容的模型服务。')
  }
  models.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
  return models
}
