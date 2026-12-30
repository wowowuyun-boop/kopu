import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'
import { normalizeModelServiceUrl } from '../../shared/luma/model-service-url'
import { readDshConfiguredModel } from '../dsh/dsh-configured-model'
import { applyManagedDshPatch, removeManagedDshPatch } from '../dsh/dsh-home-patch'
import { agentModelCatalogStore } from '../native-chat/agent-model-catalog/agent-model-catalog-store'
import { setStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { refreshDshRuntime } from './luma-dsh-refresh'
import { replaceKey } from './luma-keys'
import {
  isChatModelId,
  listModelServices,
  probeModelService,
  removeModelService,
  saveModelService,
  syncManagedServices,
  type ModelServiceFetch
} from './luma-model-services'

const SECRET_SF = 'sf-secret-key-9876543210'
const SECRET_ZHIPU = 'zhipu.secret.1234567890'
const DEEPSEEK_KEY = `sk-${'d'.repeat(32)}`

let home: string

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'luma-services-'))
})

afterEach(async () => {
  setStructuredAgentSessionHost(null)
  await rm(home, { recursive: true, force: true })
})

const credFile = (): string => join(home, '.dsh', '.credentials.yaml')
const patchFile = (): string => join(home, '.dsh', 'cordis.patch.yml')

function okModelsFetch(ids: string[]): { fetch: ModelServiceFetch; calls: { url: string; init?: RequestInit }[] } {
  const calls: { url: string; init?: RequestInit }[] = []
  const fetch: ModelServiceFetch = async (url, init) => {
    calls.push({ url, init })
    return new Response(JSON.stringify({ object: 'list', data: ids.map((id) => ({ id })) }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })
  }
  return { fetch, calls }
}

describe('normalizeModelServiceUrl', () => {
  it('accepts https and local localhost/127.0.0.1 http URLs and strips trailing slashes', () => {
    expect(normalizeModelServiceUrl(' https://api.siliconflow.cn/v1/// ')).toBe(
      'https://api.siliconflow.cn/v1'
    )
    expect(normalizeModelServiceUrl('https://open.bigmodel.cn/api/paas/v4/')).toBe(
      'https://open.bigmodel.cn/api/paas/v4'
    )
    expect(normalizeModelServiceUrl('http://localhost:8080/v1/')).toBe('http://localhost:8080/v1')
    expect(normalizeModelServiceUrl('http://127.0.0.1:20128/')).toBe('http://127.0.0.1:20128')
  })

  it('rejects non-local http, credentials, query strings, hashes, and malformed URLs', () => {
    for (const bad of [
      '',
      'not-a-url',
      'http://api.siliconflow.cn/v1',
      'http://127.0.0.2:8080/v1',
      'http://localhost.evil.com/v1',
      'ftp://api.siliconflow.cn/v1',
      'https://user:pass@api.siliconflow.cn/v1',
      'https://@api.siliconflow.cn/v1',
      'https://api.siliconflow.cn/v1?x=1',
      'https://api.siliconflow.cn/v1?',
      'https://api.siliconflow.cn/v1#top',
      'https://api.siliconflow.cn/v1#'
    ]) {
      expect(normalizeModelServiceUrl(bad), bad).toBeNull()
    }
  })
})

describe('probeModelService', () => {
  it('filters out non-chat models and sends Bearer auth with redirect=error', async () => {
    const { fetch, calls } = okModelsFetch([
      'zai-org/GLM-5.3-Flash',
      'deepseek-ai/DeepSeek-V3',
      'BAAI/bge-m3',
      'BAAI/bge-reranker-v2-m3',
      'Qwen/Qwen3-Embedding-8B',
      'deepseek-ai/DeepSeek-OCR',
      'FunAudioLLM/CosyVoice2-0.5B',
      'FunAudioLLM/SenseVoiceSmall',
      'openai/whisper-large-v3',
      'tts-1',
      'qwen-asr',
      'black-forest-labs/FLUX.1-dev',
      'wan2.1-t2v',
      'gpt-image-1',
      'moonshot-v1-8k'
    ])
    const models = await probeModelService(
      home,
      { baseUrl: 'https://api.siliconflow.cn/v1/', key: SECRET_SF },
      fetch
    )
    expect(models.map((m) => m.id)).toEqual([
      'deepseek-ai/DeepSeek-V3',
      'zai-org/GLM-5.3-Flash',
      'moonshot-v1-8k'
    ])
    expect(models.map((m) => m.name)).toEqual(['DeepSeek-V3', 'GLM-5.3-Flash', 'moonshot-v1-8k'])
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe('https://api.siliconflow.cn/v1/models')
    expect(calls[0]?.init?.redirect).toBe('error')
    expect(calls[0]?.init?.signal).toBeInstanceOf(AbortSignal)
    expect(isChatModelId('qwen-plus')).toBe(true)
    expect(isChatModelId('text-embedding-3-large')).toBe(false)
  })

  it('reports the three failure classes without leaking the key', async () => {
    for (const status of [401, 403]) {
      const err = await probeModelService(
        home,
        { baseUrl: 'https://api.siliconflow.cn/v1', key: SECRET_SF },
        async () => new Response(`rejected ${SECRET_SF}`, { status })
      ).catch((e: unknown) => e)
      expect(String(err)).toContain('密钥无效')
      expect(String(err)).not.toContain(SECRET_SF)
    }

    const networkErr = await probeModelService(
      home,
      { baseUrl: 'https://api.siliconflow.cn/v1', key: SECRET_SF },
      async () => {
        throw new TypeError(`connect failed ${SECRET_SF}`)
      }
    ).catch((e: unknown) => e)
    expect(String(networkErr)).toContain('无法连接服务')
    expect(String(networkErr)).not.toContain(SECRET_SF)

    for (const badResponse of [
      () => new Response('<html>not json</html>', { status: 200 }),
      () => new Response(JSON.stringify({ hello: 'world' }), { status: 200 }),
      () => new Response('not found', { status: 404 }),
      () => new Response('x'.repeat(2 * 1024 * 1024 + 64), { status: 200 })
    ]) {
      const formatErr = await probeModelService(
        home,
        { baseUrl: 'https://api.siliconflow.cn/v1', key: SECRET_SF },
        async () => badResponse()
      ).catch((e: unknown) => e)
      expect(String(formatErr)).toContain('该地址不是兼容的模型服务')
      expect(String(formatErr)).not.toContain(SECRET_SF)
    }
  })
})

describe('saveModelService, removeModelService, and default model override', () => {
  it('preserves Orca hook block and user lines verbatim and never writes keys into patch or results', async () => {
    await mkdir(join(home, '.dsh'), { recursive: true })
    const userAndOrca = applyManagedDshPatch(
      '# user custom comment\n- id: user-plugin\n  config:\n    keep: true\n',
      '/tmp/orca-hooks.json'
    )!
    await writeFile(patchFile(), userAndOrca, 'utf8')
    await writeFile(credFile(), 'version: 1\nrefs:\n  OTHER_REF: keep-me # note\n', 'utf8')

    const { fetch } = okModelsFetch(['zai-org/GLM-5.3-Flash', 'deepseek-ai/DeepSeek-V3'])
    const saved = await saveModelService(
      home,
      {
        preset: 'siliconflow',
        name: '硅基流动',
        baseUrl: 'https://api.siliconflow.cn/v1',
        key: SECRET_SF,
        models: [{ id: 'zai-org/GLM-5.3-Flash', name: 'GLM-5.3-Flash' }]
      },
      fetch
    )

    expect(saved).toEqual([
      {
        id: 'siliconflow',
        name: '硅基流动',
        baseUrl: 'https://api.siliconflow.cn/v1',
        models: [{ id: 'zai-org/GLM-5.3-Flash', name: 'GLM-5.3-Flash' }],
        hasKey: true
      }
    ])
    expect(JSON.stringify(saved)).not.toContain(SECRET_SF)

    const patchText = await readFile(patchFile(), 'utf8')
    expect(patchText).not.toContain(SECRET_SF)
    expect(patchText).toContain('# user custom comment')
    expect(patchText).toContain('- id: user-plugin')
    expect(patchText).toContain('keep: true')
    expect(patchText).toContain('orca-agent-hooks')
    expect(patchText).toContain('lumako-service-siliconflow')
    expect(patchText).toContain('LUMAKO_SERVICE_SILICONFLOW_KEY')

    // Orca's hook patch removal must leave our managed services untouched.
    const withoutOrca = removeManagedDshPatch(patchText)
    expect(withoutOrca.changed).toBe(true)
    expect(withoutOrca.text).toContain('lumako-service-siliconflow')
    expect(withoutOrca.text).toContain('# user custom comment')

    const credText = await readFile(credFile(), 'utf8')
    expect(credText).toContain('OTHER_REF: keep-me # note')
    expect(credText).toContain(`LUMAKO_SERVICE_SILICONFLOW_KEY: ${SECRET_SF}`)

    // Without DeepSeek official key, default model points to first service's first model.
    expect(await readDshConfiguredModel({ DSH_HOME: join(home, '.dsh') })).toBe(
      JSON.stringify(['siliconflow', 'zai-org/GLM-5.3-Flash'])
    )

    // Removing the service deletes its key and default override while preserving user & Orca lines.
    const afterRemove = await removeModelService(home, 'siliconflow')
    expect(afterRemove).toEqual([])
    const patchAfter = await readFile(patchFile(), 'utf8')
    expect(patchAfter).toContain('# user custom comment')
    expect(patchAfter).toContain('- id: user-plugin')
    expect(patchAfter).toContain('orca-agent-hooks')
    expect(patchAfter).not.toContain('lumako-service-siliconflow')
    expect(patchAfter).not.toContain('agent-default-model')
    const credAfter = await readFile(credFile(), 'utf8')
    expect(credAfter).toContain('OTHER_REF: keep-me # note')
    expect(credAfter).not.toContain('LUMAKO_SERVICE_SILICONFLOW_KEY')
    expect(credAfter).not.toContain(SECRET_SF)
  })

  it('adds agent-default-model without DeepSeek key, shifts on removal, and clears it once DeepSeek key is saved', async () => {
    const { fetch } = okModelsFetch(['zai-org/GLM-5.3-Flash', 'glm-4.5'])
    await saveModelService(
      home,
      {
        preset: 'siliconflow',
        name: '硅基流动',
        baseUrl: 'https://api.siliconflow.cn/v1',
        key: SECRET_SF,
        models: [{ id: 'zai-org/GLM-5.3-Flash', name: 'GLM-5.3-Flash' }]
      },
      fetch
    )
    await saveModelService(
      home,
      {
        preset: 'zhipu',
        name: '智谱',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        key: SECRET_ZHIPU,
        models: [{ id: 'glm-4.5', name: 'glm-4.5' }]
      },
      fetch
    )
    expect(await readDshConfiguredModel({ DSH_HOME: join(home, '.dsh') })).toBe(
      JSON.stringify(['siliconflow', 'zai-org/GLM-5.3-Flash'])
    )

    // Removing first service shifts default to second service.
    await removeModelService(home, 'siliconflow')
    expect(await readDshConfiguredModel({ DSH_HOME: join(home, '.dsh') })).toBe(
      JSON.stringify(['zhipu', 'glm-4.5'])
    )

    // Saving DeepSeek official key removes the override.
    await replaceKey(home, DEEPSEEK_KEY)
    expect(await readDshConfiguredModel({ DSH_HOME: join(home, '.dsh') })).toBeUndefined()
    expect(await readFile(patchFile(), 'utf8')).not.toContain('agent-default-model')
    expect(await listModelServices(home)).toHaveLength(1)
  })

  it('supports editing an existing service without re-entering its key and enforces max 30 models', async () => {
    const { fetch } = okModelsFetch(['m1', 'm2'])
    await saveModelService(
      home,
      {
        preset: 'custom',
        name: '本地网关',
        baseUrl: 'http://127.0.0.1:20128/v1/',
        key: SECRET_SF,
        models: [{ id: 'm1', name: 'm1' }]
      },
      fetch
    )
    const [created] = await listModelServices(home)
    expect(created?.id).toMatch(/^custom-/)
    expect(created?.baseUrl).toBe('http://127.0.0.1:20128/v1')

    // Probe and edit using stored key.
    const probed = await probeModelService(
      home,
      { id: created!.id, baseUrl: created!.baseUrl },
      fetch
    )
    expect(probed.map((m) => m.id)).toEqual(['m1', 'm2'])

    const updated = await saveModelService(
      home,
      {
        id: created!.id,
        name: '本地网关 2',
        baseUrl: created!.baseUrl,
        models: [
          { id: 'm1', name: 'm1' },
          { id: 'm2', name: 'm2' }
        ]
      },
      fetch
    )
    expect(updated[0]).toMatchObject({ id: created!.id, name: '本地网关 2', hasKey: true })
    expect(updated[0]?.models).toHaveLength(2)

    const tooMany = Array.from({ length: 31 }, (_, i) => ({ id: `m-${i}`, name: `m-${i}` }))
    await expect(
      saveModelService(
        home,
        { id: created!.id, name: '本地网关 2', baseUrl: created!.baseUrl, models: tooMany },
        fetch
      )
    ).rejects.toThrow('最多勾选 30 个模型')
  })

  it('never overwrites a broken cordis.patch.yml or broken .credentials.yaml', async () => {
    await mkdir(join(home, '.dsh'), { recursive: true })
    const brokenPatch = '- insert: [unterminated'
    await writeFile(patchFile(), brokenPatch, 'utf8')
    const { fetch } = okModelsFetch(['m1'])
    await expect(
      saveModelService(
        home,
        {
          preset: 'siliconflow',
          name: '硅基流动',
          baseUrl: 'https://api.siliconflow.cn/v1',
          key: SECRET_SF,
          models: [{ id: 'm1', name: 'm1' }]
        },
        fetch
      )
    ).rejects.toThrow('模型配置文件损坏')
    expect(await readFile(patchFile(), 'utf8')).toBe(brokenPatch)

    await writeFile(patchFile(), '[{ id: existing }]\n', 'utf8')
    await expect(
      saveModelService(
        home,
        {
          preset: 'siliconflow',
          name: '硅基流动',
          baseUrl: 'https://api.siliconflow.cn/v1',
          key: SECRET_SF,
          models: [{ id: 'm1', name: 'm1' }]
        },
        fetch
      )
    ).rejects.toThrow('格式不受支持')
    expect(await readFile(patchFile(), 'utf8')).toBe('[{ id: existing }]\n')

    await writeFile(patchFile(), '[]\n', 'utf8')
    const brokenCred = `refs: {DEEPSEEK_API_KEY: ${SECRET_SF}`
    await writeFile(credFile(), brokenCred, 'utf8')
    const err = await saveModelService(
      home,
      {
        preset: 'siliconflow',
        name: '硅基流动',
        baseUrl: 'https://api.siliconflow.cn/v1',
        key: SECRET_SF,
        models: [{ id: 'm1', name: 'm1' }]
      },
      fetch
    ).catch((e: unknown) => e)
    expect(String(err)).toContain('密钥文件损坏')
    expect(String(err)).not.toContain(SECRET_SF)
    expect(await readFile(credFile(), 'utf8')).toBe(brokenCred)
  })
})

describe('refreshDshRuntime', () => {
  it('expires the DSH model catalog cache and releases only idle DSH sessions', async () => {
    const expireSpy = vi.spyOn(agentModelCatalogStore, 'expireAgent')
    const releaseIdleSession = vi.fn(async () => {})
    setStructuredAgentSessionHost({
      loadedSessionIds: () => ['dsh-1', 'codex-1', 'dsh-2'],
      sessionAgent: (id: string) => (id.startsWith('dsh') ? 'dsh' : 'codex'),
      releaseIdleSession
    } as unknown as StructuredAgentSessionHost)

    await refreshDshRuntime()

    expect(expireSpy).toHaveBeenCalledWith('dsh')
    expect(releaseIdleSession).toHaveBeenCalledTimes(2)
    expect(releaseIdleSession).toHaveBeenCalledWith('dsh-1', true)
    expect(releaseIdleSession).toHaveBeenCalledWith('dsh-2', true)
    expireSpy.mockRestore()
  })
})

describe('where a saved key may go', () => {
  const custom = { preset: 'custom' as const, name: '自建', baseUrl: 'https://one.example/v1', models: [{ id: 'm', name: 'm' }] }
  it('asks for the key again when the address is another one, and sends the old one nowhere', async () => {
    const { fetch, calls } = okModelsFetch(['m'])
    const [{ id }] = (await saveModelService(home, { ...custom, key: SECRET_SF }, fetch)) as [{ id: string }]
    calls.length = 0
    const moved = { ...custom, id, baseUrl: 'https://two.example/v1' }
    await expect(probeModelService(home, moved, fetch)).rejects.toThrow('请填写密钥')
    await expect(saveModelService(home, moved, fetch)).rejects.toThrow('请填写密钥')
    expect(calls).toEqual([])
    await probeModelService(home, { id, baseUrl: 'https://one.example/v1/' }, fetch)
    expect(calls).toHaveLength(1)
  })
  it('never deletes a key that is not its own', async () => {
    const { fetch } = okModelsFetch(['m'])
    await replaceKey(home, DEEPSEEK_KEY)
    const [{ id }] = (await saveModelService(home, { ...custom, key: SECRET_SF }, fetch)) as [{ id: string }]
    await writeFile(patchFile(), (await readFile(patchFile(), 'utf8')).replace(/LUMAKO_SERVICE_\w+/, 'DEEPSEEK_API_KEY'))
    await removeModelService(home, id)
    expect(await readFile(credFile(), 'utf8')).toContain(DEEPSEEK_KEY)
  })
  it('keeps a DeepSeek key that was saved beside a broken config', async () => {
    await mkdir(join(home, '.dsh'), { recursive: true })
    await writeFile(patchFile(), '- [broken')
    expect(await replaceKey(home, DEEPSEEK_KEY)).toEqual([{ provider: 'deepseek', saved: true }])
    expect(await readFile(patchFile(), 'utf8')).toBe('- [broken')
  })
})

describe('how hard a service model thinks', () => {
  const FLASH = 'deepseek-ai/DeepSeek-V4.1-Flash'
  const EFFORTS = { minimal: 'none', low: 'low', medium: 'medium', high: 'high', max: 'max' }
  const modelsIn = async (): Promise<unknown> => {
    const rows = parse(await readFile(patchFile(), 'utf8')) as { insert?: { config: { models: unknown } }[] }[]
    return rows.flatMap(({ insert }) => insert ?? []).map(({ config }) => config.models)
  }

  it('declares levels only for a model tried at that very address', async () => {
    const { fetch } = okModelsFetch([FLASH])
    const models = [FLASH, 'zai-org/GLM-5.3-Flash', `Pro/${FLASH}`].map((id) => ({ id, name: 'm' }))
    await saveModelService(home, { preset: 'siliconflow', name: '', baseUrl: '', key: SECRET_SF, models }, fetch)
    await saveModelService(home, { preset: 'custom', name: '别家', baseUrl: 'https://example.com/v1', key: SECRET_SF, models: models.slice(0, 1) }, fetch)
    const [ours, other] = (await modelsIn()) as Record<string, unknown>[][]
    expect(ours!.map(({ reasoningEfforts }) => reasoningEfforts)).toEqual([EFFORTS, undefined, undefined])
    expect(ours!.map(({ contextWindow }) => contextWindow)).toEqual([1_000_000, undefined, undefined])
    expect(other!.map(({ reasoningEfforts }) => reasoningEfforts)).toEqual([undefined])
  })

  it('brings a service saved earlier up to date once, touching neither its key nor anything around it', async () => {
    const { fetch } = okModelsFetch([FLASH])
    await saveModelService(home, { preset: 'siliconflow', name: '', baseUrl: '', key: SECRET_SF, models: [{ id: FLASH, name: 'Flash' }] }, fetch)
    const now = await readFile(patchFile(), 'utf8')
    const before = now
      .replace(/^ +reasoningEfforts:\n(?: +(?:minimal|low|medium|high|max): .*\n)+/m, '')
      .replace(/apiKeyEnv: .*/, 'apiKeyEnv: MY_OWN_REF')
    expect(before).not.toContain('reasoningEfforts')
    const mine = '# mine\n- id: my-row\n  disabled: true\n'
    await writeFile(patchFile(), mine + before)
    const keys = await readFile(credFile(), 'utf8')

    expect(await syncManagedServices(home)).toBe(true)
    const after = await readFile(patchFile(), 'utf8')
    expect(after).toBe(mine + now.replace(/apiKeyEnv: .*/, 'apiKeyEnv: MY_OWN_REF'))
    expect(await readFile(credFile(), 'utf8')).toBe(keys)
    expect(await syncManagedServices(home)).toBe(false)
  })

  it('writes nothing where no service was saved', async () => {
    expect(await syncManagedServices(home)).toBe(false)
    await expect(readFile(patchFile(), 'utf8')).rejects.toThrow()
  })
})
