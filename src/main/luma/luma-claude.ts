import type { AgentModelCatalogResolvedProbe } from '../native-chat/agent-model-catalog/agent-model-catalog-discovery'
import {
  assertStructuredAgentResolutionCurrent,
  type StructuredAgentResolutionOperation
} from '../native-chat/agent-launch/structured-agent-command-resolution'
import { accountModels, claudeAuth, isolatedClaudeEnv } from './luma-claude-account'
import type { ClaudeAction, LumaKey } from '../../shared/luma/luma-contract'
export { claudeHome } from './luma-claude-account'
import { getSecretStore } from '../../shared/secure-storage/secret-store'
import { getMainHttpClient } from '../network/http-client'
import { createLumaStore, LumaError } from './luma-store'
import { askVersion, testedClaudeProgram } from './luma-user-programs'
import { isTested } from './luma-tested-programs'

type Model = { id: string; label: string }
const store = createLumaStore<{
  sealed: string
  models: Model[]
  mode?: 'key' | 'account'
  linked?: boolean
}>('anthropic-credential', () => ({
  sealed: '',
  models: []
}))

export async function claudeModels(): Promise<Model[]> {
  if (await accountSelected()) {
    if (!(await signedIn())) return []
    return accountModels(await claudeProgram())
  }
  return (await hasClaudeKey()) ? (await store.read()).models : []
}
const shape = /^sk-ant-[A-Za-z0-9_-]{16,}$/

export async function hasClaudeKey(): Promise<boolean> {
  try {
    return Boolean(await readKey())
  } catch {
    return false
  }
}

async function readKey(): Promise<string> {
  try {
    const { sealed } = await store.read()
    if (sealed) {
      const key = getSecretStore().decryptString(Buffer.from(sealed, 'base64'))
      if (shape.test(key)) return key
    }
  } catch {
    // Never forward storage errors to a renderer.
  }
  throw new LumaError('key_missing', '请填写 Claude API 密钥。')
}

export async function saveClaudeKey(given: string): Promise<void> {
  const key = given.trim()
  if (!shape.test(key)) throw new LumaError('key_shape', '请输入完整的 Anthropic API 密钥。')
  let response: Response
  let models: Model[] = []
  try {
    response = await getMainHttpClient().fetch('https://api.anthropic.com/v1/models?limit=100', {
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      redirect: 'error',
      signal: AbortSignal.timeout(15000)
    })
    if (response.ok) {
      const body: unknown = await response.json()
      if (!body || typeof body !== 'object' || !('data' in body) || !Array.isArray(body.data))
        throw Error()
      models = body.data.flatMap((item: unknown) => {
        if (
          !item ||
          typeof item !== 'object' ||
          !('id' in item) ||
          typeof item.id !== 'string' ||
          !/^claude-[a-z0-9.-]+$/.test(item.id)
        )
          return []
        const label =
          'display_name' in item &&
          typeof item.display_name === 'string' &&
          !item.display_name.includes(key)
            ? item.display_name
            : item.id
        return [{ id: item.id, label }]
      })
      if (!models.length) throw Error()
    } else {
      await response.body?.cancel()
    }
  } catch {
    throw new LumaError('key_untried', '无法连接 Anthropic，请检查网络后重试。')
  }
  if (!response.ok) {
    throw response.status === 401 || response.status === 403
      ? new LumaError('key_refused', '密钥无效或无权访问，请检查后重试。')
      : new LumaError('key_untried', '暂时无法验证密钥，请稍后重试。')
  }
  try {
    const secrets = getSecretStore()
    if (!secrets.isEncryptionAvailable() || secrets.describeSealing?.().kind !== 'os-keychain')
      throw Error()
    const sealed = secrets.encryptString(key).toString('base64')
    await store.update((state) => {
      state.mode = 'key'
      state.sealed = sealed
      state.models = models
    })
  } catch {
    throw new LumaError('key_file', '无法安全保存密钥，请检查系统加密设置。')
  }
}

export async function claudeProgram(): Promise<string> {
  const command =
    (await testedClaudeProgram()) ??
    (await import('../managed-agent-cli/managed-agent-cli-registry')).managedAgentCommand('claude')
  if (!command || !isTested('claude', await askVersion('claude', command))) {
    throw new LumaError('program', '请在账号设置中下载 Claude Code。')
  }
  return command
}

// Add the key after launch bookkeeping, never to command arguments, session state or a probe identity.
export async function prepareClaudeEnv(env: Record<string, string>): Promise<void> {
  for (const key of Object.keys(env)) {
    if (
      /^(ANTHROPIC_|CLAUDE_|CLAUDECODE|DEBUG$|NODE_DEBUG$|NODE_OPTIONS$|BASH_ENV$|ENV$)/i.test(key)
    )
      delete env[key]
  }
  Object.assign(env, {
    ...isolatedClaudeEnv(),
    CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1'
  })
  if (await accountSelected()) {
    if (!(await signedIn())) throw new LumaError('auth', '请先登录 Claude Code。')
  } else env.ANTHROPIC_API_KEY = await readKey()
}

async function accountSelected(): Promise<boolean> {
  const state = await store.read()
  return state.mode ? state.mode === 'account' : !state.sealed
}

async function signedIn(): Promise<boolean> {
  return !!(await store.read()).linked && claudeAuth(await claudeProgram(), 'status')
}

export async function claudeChoice(): Promise<LumaKey> {
  return {
    provider: 'claude',
    saved: await hasClaudeKey(),
    mode: (await accountSelected()) ? 'account' : 'key',
    loggedIn: await signedIn().catch(() => false)
  }
}

export async function chooseClaude(action: ClaudeAction): Promise<void> {
  if (action === 'key') {
    await readKey()
    await store.update((s) => {
      s.mode = 'key'
    })
    return
  }
  const command = await claudeProgram()
  if (action === 'logout') {
    await claudeAuth(command, 'logout')
    if (await claudeAuth(command, 'status')) throw new LumaError('auth', 'Claude Code 未退出登录。')
    await store.update((s) => {
      s.linked = false
    })
    return
  }
  if (action === 'login') await claudeAuth(command, 'login')
  if (!(await claudeAuth(command, 'status'))) throw new LumaError('auth', '请先登录 Claude Code。')
  await store.update((s) => {
    s.linked = true
    s.mode = 'account'
  })
}

export async function claudeCatalog(
  operation?: StructuredAgentResolutionOperation
): Promise<AgentModelCatalogResolvedProbe> {
  const models = await claudeModels()
  return {
    identity: { provider: 'anthropic', models },
    run: async (signal, current = operation) => {
      signal?.throwIfAborted()
      assertStructuredAgentResolutionCurrent(current)
      return {
        origin: 'probe',
        accountKnown: true,
        models: models.map((model) => ({
          ...model,
          isDefault: false,
          effortsKnown: false,
          efforts: []
        }))
      }
    }
  }
}
