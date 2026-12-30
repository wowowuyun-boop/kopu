// Official GitHub OAuth 2.0 Device Authorization Grant (RFC 8628) for Kopu's direct remote GitHub MCP.
// Reuses Orca's host MCP list (mcp-host-list) and sealed OAuth store (bot-tool-credentials + bot-tool-oauth-tokens)
// so encryption, token refresh, per-Bot workspace switches, and relay revocation all share one mechanism.
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { z } from 'zod'
import { freeBotToolName } from '../../../shared/bot-tools'
import {
  GITHUB_CLIENT_ID,
  GITHUB_DEVICE_CODE_URL,
  GITHUB_MCP_URL,
  GITHUB_MINIMAL_SCOPE,
  GITHUB_OAUTH_ISSUER,
  GITHUB_TOKEN_URL,
  GITHUB_USER_API_URL,
  githubFailureMessage,
  isAllowedGitHubUrl,
  isGitHubMcpUrl,
  type GitHubDeviceFailure,
  type GitHubStatus
} from '../../../shared/luma/github'
import type { McpServerWorkspaces } from '../../../shared/mcp-servers/mcp-servers'
import {
  botToolCredentialsReader,
  botToolCredentialsTransaction,
  commitBotToolOAuth,
  newBotToolCredentialId,
  type BotToolOAuthRecord
} from '../bot-tool-credentials'
import { onBotToolCredentialEnded } from '../bot-tool-credential-ended'
import { announceBotToolSignInChanged } from '../bot-tool-sign-in-changed'
import {
  changeHostEntries,
  readHostEntries,
  removeMcpServer,
  type HostEntry
} from '../../mcp-servers/mcp-host-list'
import { mcpHostListFolder } from '../../mcp-servers/mcp-host-list-folder'
import { lumaProxyDown, PROXY_DOWN_TEXT } from '../../luma/luma-proxy-state'
import { botToolSignInStatusOf } from './bot-tool-oauth-tokens'
import { secureOAuthFetch, type OAuthFetch } from './secure-oauth-fetch'
import type { AddressLookup } from './oauth-endpoint-address'

const DEVICE_GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code'
const REQUEST_DEADLINE_MS = 15_000
const USER_PROFILE_DEADLINE_MS = 10_000
const DEFAULT_INTERVAL_SEC = 5
const DEFAULT_EXPIRES_IN_SEC = 900
const MAX_EXPIRES_IN_SEC = 3_600
/** In a row. A line that drops for half a minute must not cost the owner the code they are typing in. */
const DEFAULT_MAX_NETWORK_ERRORS = 8
/** Every Bot can use it once connected, later ones too; the owner turns it off per Bot. */
const EVERY_BOT_WORKSPACES: McpServerWorkspaces = { later: true, on: [], off: [] }

export type GitHubDeviceFlowEndpoints = {
  mcpUrl: string
  issuer: string
  deviceCodeUrl: string
  tokenUrl: string
  userApiUrl: string
  clientId: string
  scope: string
}

export type GitHubDeviceFlowDeps = {
  fetch?: OAuthFetch
  lookup?: AddressLookup
  now?: () => number
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  openBrowser?: (url: string) => Promise<void>
  endpoints?: Partial<GitHubDeviceFlowEndpoints>
  maxNetworkErrors?: number
  minIntervalMs?: number
}

const DEFAULT_ENDPOINTS: GitHubDeviceFlowEndpoints = {
  mcpUrl: GITHUB_MCP_URL,
  issuer: GITHUB_OAUTH_ISSUER,
  deviceCodeUrl: GITHUB_DEVICE_CODE_URL,
  tokenUrl: GITHUB_TOKEN_URL,
  userApiUrl: GITHUB_USER_API_URL,
  clientId: GITHUB_CLIENT_ID,
  scope: GITHUB_MINIMAL_SCOPE
}

let deps: GitHubDeviceFlowDeps = {}

export function setGitHubDeviceFlowDeps(next: GitHubDeviceFlowDeps): void {
  deps = next
}

const currentEndpoints = (): GitHubDeviceFlowEndpoints => ({
  ...DEFAULT_ENDPOINTS,
  ...deps.endpoints
})

const currentNow = (): number => (deps.now ?? Date.now)()

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (deps.sleep) {
    return deps.sleep(ms, signal)
  }
  if (signal.aborted) {
    return Promise.resolve()
  }
  return new Promise((resolveSleep) => {
    const onAbort = () => {
      clearTimeout(timer)
      resolveSleep()
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolveSleep()
    }, Math.max(0, ms))
    timer.unref?.()
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function oauthFetch(resource: string, signal: AbortSignal, deadlineMs = REQUEST_DEADLINE_MS): OAuthFetch {
  return secureOAuthFetch({
    resource,
    signal,
    deadlineMs,
    ...(deps.lookup ? { lookup: deps.lookup } : {}),
    ...(deps.fetch ? { fetch: deps.fetch } : {})
  })
}

function failureText(code: GitHubDeviceFailure): string {
  if (code === 'unavailable' && lumaProxyDown()) {
    return PROXY_DOWN_TEXT
  }
  return githubFailureMessage(code)
}

const DeviceCodeResponseSchema = z.object({
  device_code: z.string().min(1),
  user_code: z.string().min(1),
  verification_uri: z.string().min(1),
  expires_in: z.coerce.number().positive().optional(),
  interval: z.coerce.number().positive().optional()
})

const TokenPollResponseSchema = z.looseObject({
  access_token: z.string().min(1).optional(),
  token_type: z.string().optional(),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.coerce.number().positive().optional(),
  refresh_token_expires_in: z.coerce.number().positive().optional(),
  scope: z.string().optional(),
  error: z.string().optional(),
  interval: z.coerce.number().positive().optional()
})

const UserProfileSchema = z.object({
  login: z.string().min(1).max(100)
})

type ActiveFlow =
  | {
      kind: 'starting'
      controller: AbortController
      credentialId?: string
    }
  | {
      kind: 'waiting'
      controller: AbortController
      userCode: string
      verificationUri: string
      expiresAt: number
      interval: number
      credentialId?: string
      completing: boolean
      done: Promise<void>
    }
  | {
      kind: 'failed'
      failure: GitHubDeviceFailure
      error: string
    }

const flows = new Map<string, ActiveFlow>()
const folderKey = (folder: string): string => resolve(folder)

onBotToolCredentialEnded(({ folder, credentialId }) => {
  const key = folderKey(folder)
  const flow = flows.get(key)
  if (
    flow &&
    (flow.kind === 'starting' || (flow.kind === 'waiting' && !flow.completing)) &&
    flow.credentialId === credentialId
  ) {
    flow.controller.abort()
    flows.delete(key)
  }
})

/** For tests: aborts and clears all in-memory device flow state. */
export function resetGitHubDeviceFlowStateForTests(): void {
  for (const flow of flows.values()) {
    if (flow.kind === 'starting' || flow.kind === 'waiting') {
      flow.controller.abort()
    }
  }
  flows.clear()
}

function matchesGitHubEntry(entry: HostEntry, mcpUrl: string): boolean {
  return (
    'url' in entry.server &&
    (isGitHubMcpUrl(entry.server.url) || entry.server.url === mcpUrl)
  )
}

type PersistedGitHub = {
  entry: HostEntry | null
  serverId?: string
  credentialId?: string
  account?: string
  signIn: 'signed-in' | 'lost' | 'signed-out' | 'none'
}

async function readPersistedGitHub(
  folder: string,
  mcpUrl: string
): Promise<PersistedGitHub> {
  const { entries } = await readHostEntries(folder)
  const entry = entries.find((candidate) => matchesGitHubEntry(candidate, mcpUrl)) ?? null
  if (!entry || !('url' in entry.server)) {
    return { entry: null, signIn: 'none' }
  }
  const credentialId = entry.server.credential
  if (!credentialId) {
    return { entry, serverId: entry.id, signIn: 'none' }
  }
  const reader = botToolCredentialsReader(folder)
  const oauth = reader.oauth(credentialId)
  if (oauth) {
    const status = botToolSignInStatusOf(oauth)
    return {
      entry,
      serverId: entry.id,
      credentialId,
      account: oauth.record.account,
      signIn: status?.state ?? 'signed-out'
    }
  }
  if (reader.unreadable(credentialId)) {
    return { entry, serverId: entry.id, credentialId, signIn: 'lost' }
  }
  return { entry, serverId: entry.id, credentialId, signIn: 'signed-out' }
}

async function fetchGitHubAccount(
  accessToken: string,
  endpoints: GitHubDeviceFlowEndpoints,
  signal: AbortSignal
): Promise<string | undefined> {
  try {
    const fetchFn = oauthFetch(endpoints.mcpUrl, signal, USER_PROFILE_DEADLINE_MS)
    const response = await fetchFn(endpoints.userApiUrl, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: 'application/vnd.github+json',
        'user-agent': 'Kopu'
      },
      signal
    })
    if (!response.ok) {
      return undefined
    }
    const parsed = UserProfileSchema.safeParse(await response.json())
    return parsed.success ? parsed.data.login : undefined
  } catch {
    return undefined
  }
}

async function saveGitHubTokens(
  folder: string,
  endpoints: GitHubDeviceFlowEndpoints,
  tokens: NonNullable<BotToolOAuthRecord['tokens']>,
  account: string | undefined,
  signal: AbortSignal
): Promise<{ serverId: string; credentialId: string } | null> {
  if (signal.aborted) {
    return null
  }
  const { entries } = await readHostEntries(folder)
  const existing = entries.find((candidate) => matchesGitHubEntry(candidate, endpoints.mcpUrl))
  const nowMs = currentNow()
  const nextRecord: BotToolOAuthRecord = {
    resource: endpoints.mcpUrl,
    issuer: endpoints.issuer,
    scope: tokens.scope ?? endpoints.scope,
    client: { client_id: endpoints.clientId },
    tokens,
    obtainedAt: nowMs,
    ...(account ? { account } : {})
  }

  if (existing && 'url' in existing.server && existing.server.credential) {
    const credentialId = existing.server.credential
    const reader = botToolCredentialsReader(folder)
    const existingOAuth = reader.oauth(credentialId)
    const unreadable = !existingOAuth && reader.unreadable(credentialId)
    if (existingOAuth || unreadable) {
      const committed = await botToolCredentialsTransaction(folder, () => {
        if (signal.aborted) {
          return undefined
        }
        return commitBotToolOAuth(
          folder,
          credentialId,
          (current) => ({
            url: existing.server && 'url' in existing.server ? existing.server.url : endpoints.mcpUrl,
            grant: (current?.grant ?? 0) + 1,
            record: nextRecord
          }),
          { replaceUnreadable: unreadable }
        )
      })
      if (!committed) {
        return null
      }
      announceBotToolSignInChanged(folder)
      return { serverId: existing.id, credentialId }
    }
  }

  if (signal.aborted) {
    return null
  }

  const credentialId = newBotToolCredentialId()
  const serverId = existing?.id ?? randomUUID()
  const isNewEntry = !existing

  await changeHostEntries(
    folder,
    (currentEntries) => {
      const match = currentEntries.find((candidate) =>
        matchesGitHubEntry(candidate, endpoints.mcpUrl)
      )
      if (match && 'url' in match.server) {
        return currentEntries.map((candidate) =>
          candidate === match
            ? {
                ...match,
                server: { ...match.server, url: endpoints.mcpUrl, credential: credentialId }
              }
            : candidate
        )
      }
      const taken = new Set(currentEntries.map((candidate) => candidate.server.name))
      const name = freeBotToolName('github', taken)
      const created: HostEntry = {
        id: serverId,
        server: { name, url: endpoints.mcpUrl, credential: credentialId },
        extras: { id: serverId, workspaces: EVERY_BOT_WORKSPACES }
      }
      return [...currentEntries, created]
    },
    { credentials: new Map([[credentialId, { url: endpoints.mcpUrl, signIn: true as const }]]) }
  )

  try {
    const committed = await botToolCredentialsTransaction(folder, () => {
      if (signal.aborted) {
        return undefined
      }
      return commitBotToolOAuth(folder, credentialId, (current) => ({
        url: endpoints.mcpUrl,
        grant: (current?.grant ?? 0) + 1,
        record: nextRecord
      }))
    })
    if (!committed) {
      if (isNewEntry) {
        await removeMcpServer(serverId, folder).catch(() => undefined)
      }
      return null
    }
  } catch (error) {
    if (isNewEntry) {
      await removeMcpServer(serverId, folder).catch(() => undefined)
    }
    throw error
  }
  announceBotToolSignInChanged(folder)
  return { serverId, credentialId }
}

function mapTokenError(error: string): GitHubDeviceFailure {
  switch (error) {
    case 'expired_token':
      return 'expired'
    case 'access_denied':
      return 'denied'
    case 'unsupported_grant_type':
    case 'device_flow_disabled':
      return 'unsupported'
    default:
      return 'refused'
  }
}

async function pollForToken(
  folder: string,
  flow: Extract<ActiveFlow, { kind: 'waiting' }>,
  deviceCode: string,
  endpoints: GitHubDeviceFlowEndpoints
): Promise<void> {
  const key = folderKey(folder)
  const { signal } = flow.controller
  const maxNetworkErrors = deps.maxNetworkErrors ?? DEFAULT_MAX_NETWORK_ERRORS
  const minIntervalMs = deps.minIntervalMs ?? 1_000
  let networkErrors = 0

  const fail = (failure: GitHubDeviceFailure): void => {
    if (flows.get(key) === flow && !signal.aborted) {
      flows.set(key, { kind: 'failed', failure, error: failureText(failure) })
    }
  }

  while (!signal.aborted) {
    const remainingMs = flow.expiresAt - currentNow()
    if (remainingMs <= 0) {
      fail('expired')
      return
    }
    const waitMs = Math.min(Math.max(flow.interval * 1000, minIntervalMs), remainingMs)
    await abortableSleep(waitMs, signal)
    if (signal.aborted || flows.get(key) !== flow) {
      return
    }
    if (currentNow() >= flow.expiresAt) {
      fail('expired')
      return
    }

    let response: Response
    try {
      const fetchFn = oauthFetch(endpoints.mcpUrl, signal)
      response = await fetchFn(endpoints.tokenUrl, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          client_id: endpoints.clientId,
          device_code: deviceCode,
          grant_type: DEVICE_GRANT_TYPE
        }),
        signal
      })
    } catch {
      if (signal.aborted || flows.get(key) !== flow) {
        return
      }
      networkErrors += 1
      if (networkErrors >= maxNetworkErrors) {
        fail('unavailable')
        return
      }
      continue
    }

    if (signal.aborted || flows.get(key) !== flow) {
      return
    }
    if (response.status >= 500 || response.status === 408 || response.status === 429) {
      networkErrors += 1
      if (networkErrors >= maxNetworkErrors) {
        fail('unavailable')
        return
      }
      continue
    }

    let raw: unknown
    try {
      raw = await response.json()
    } catch {
      fail('refused')
      return
    }
    const parsed = TokenPollResponseSchema.safeParse(raw)
    if (!parsed.success) {
      fail('refused')
      return
    }
    networkErrors = 0
    const data = parsed.data

    if (data.error) {
      if (data.error === 'authorization_pending') {
        continue
      }
      if (data.error === 'slow_down') {
        flow.interval =
          data.interval !== undefined && data.interval > flow.interval
            ? data.interval
            : flow.interval + 5
        continue
      }
      fail(mapTokenError(data.error))
      return
    }

    if (data.access_token) {
      const tokens: NonNullable<BotToolOAuthRecord['tokens']> = {
        access_token: data.access_token,
        token_type: data.token_type || 'bearer',
        ...(data.refresh_token ? { refresh_token: data.refresh_token } : {}),
        ...(data.expires_in !== undefined ? { expires_in: data.expires_in } : {}),
        ...(data.refresh_token_expires_in !== undefined
          ? { refresh_token_expires_in: data.refresh_token_expires_in }
          : {}),
        ...(data.scope ? { scope: data.scope } : {})
      }
      const account = await fetchGitHubAccount(data.access_token, endpoints, signal)
      if (signal.aborted || flows.get(key) !== flow) {
        return
      }
      flow.completing = true
      try {
        const saved = await saveGitHubTokens(folder, endpoints, tokens, account, signal)
        if (!saved) {
          return
        }
        if (flows.get(key) === flow) {
          flows.delete(key)
        }
      } catch {
        fail('unavailable')
      } finally {
        flow.completing = false
      }
      return
    }

    fail('refused')
    return
  }
}

/**
 * Starts a GitHub Device Flow sign-in: requests a device code, validates that verification_uri
 * is https://github.com/login/device, optionally opens it in the user's real browser, and polls
 * in the background until approved, cancelled, denied, expired, or offline.
 */
export async function startGitHubDeviceFlow(
  options: { openBrowser?: boolean; folder?: string } = {}
): Promise<GitHubStatus> {
  const folder = options.folder ?? mcpHostListFolder()
  const key = folderKey(folder)
  const endpoints = currentEndpoints()

  const prior = flows.get(key)
  if (prior && (prior.kind === 'starting' || prior.kind === 'waiting')) {
    prior.controller.abort()
  }

  const controller = new AbortController()
  const persisted = await readPersistedGitHub(folder, endpoints.mcpUrl)
  const starting: ActiveFlow = {
    kind: 'starting',
    controller,
    credentialId: persisted.credentialId
  }
  flows.set(key, starting)

  const failStart = (failure: GitHubDeviceFailure): GitHubStatus => {
    const error = failureText(failure)
    if (flows.get(key) === starting) {
      flows.set(key, { kind: 'failed', failure, error })
    }
    return {
      state: 'failed',
      failure,
      error,
      ...(persisted.serverId ? { serverId: persisted.serverId } : {}),
      ...(persisted.account ? { account: persisted.account } : {})
    }
  }

  let response: Response
  try {
    const fetchFn = oauthFetch(endpoints.mcpUrl, controller.signal)
    response = await fetchFn(endpoints.deviceCodeUrl, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        client_id: endpoints.clientId,
        scope: endpoints.scope
      }),
      signal: controller.signal
    })
  } catch {
    if (controller.signal.aborted || flows.get(key) !== starting) {
      return githubDeviceFlowStatus(folder)
    }
    return failStart('unavailable')
  }

  if (controller.signal.aborted || flows.get(key) !== starting) {
    return githubDeviceFlowStatus(folder)
  }
  if (response.status >= 500 || response.status === 408 || response.status === 429) {
    return failStart('unavailable')
  }

  let raw: unknown
  try {
    raw = await response.json()
  } catch {
    return failStart('refused')
  }

  if (
    raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    typeof (raw as { error?: unknown }).error === 'string'
  ) {
    return failStart(mapTokenError((raw as { error: string }).error))
  }

  const parsed = DeviceCodeResponseSchema.safeParse(raw)
  if (!parsed.success) {
    return failStart('refused')
  }

  const { device_code, user_code, verification_uri } = parsed.data
  if (!isAllowedGitHubUrl(verification_uri)) {
    return failStart('refused')
  }

  const expiresInSec = Math.min(
    Math.max(Math.floor(parsed.data.expires_in ?? DEFAULT_EXPIRES_IN_SEC), 1),
    MAX_EXPIRES_IN_SEC
  )
  const interval = Math.max(Math.floor(parsed.data.interval ?? DEFAULT_INTERVAL_SEC), 1)
  const expiresAt = currentNow() + expiresInSec * 1000

  if (options.openBrowser !== false && deps.openBrowser) {
    try {
      await deps.openBrowser(verification_uri)
    } catch {
      // The code and the address are on screen: the owner can open the page themselves.
    }
  }

  if (controller.signal.aborted || flows.get(key) !== starting) {
    return githubDeviceFlowStatus(folder)
  }

  let resolveDone!: () => void
  const done = new Promise<void>((res) => {
    resolveDone = res
  })
  const waiting: Extract<ActiveFlow, { kind: 'waiting' }> = {
    kind: 'waiting',
    controller,
    userCode: user_code,
    verificationUri: verification_uri,
    expiresAt,
    interval,
    credentialId: persisted.credentialId,
    completing: false,
    done
  }
  flows.set(key, waiting)

  void pollForToken(folder, waiting, device_code, endpoints)
    .catch(() => undefined)
    .finally(() => resolveDone())

  return {
    state: 'waiting',
    userCode: waiting.userCode,
    verificationUri: waiting.verificationUri,
    expiresAt: waiting.expiresAt,
    interval: waiting.interval,
    ...(persisted.serverId ? { serverId: persisted.serverId } : {}),
    ...(persisted.account ? { account: persisted.account } : {})
  }
}

/** Current GitHub connection & device-flow status (safe to poll frequently; makes no network calls). */
export async function githubDeviceFlowStatus(folder = mcpHostListFolder()): Promise<GitHubStatus> {
  const key = folderKey(folder)
  const endpoints = currentEndpoints()
  const persisted = await readPersistedGitHub(folder, endpoints.mcpUrl)
  const flow = flows.get(key)

  if (flow?.kind === 'waiting') {
    if (currentNow() >= flow.expiresAt) {
      flow.controller.abort()
      const error = failureText('expired')
      flows.set(key, { kind: 'failed', failure: 'expired', error })
      return {
        state: 'failed',
        failure: 'expired',
        error,
        ...(persisted.serverId ? { serverId: persisted.serverId } : {}),
        ...(persisted.account ? { account: persisted.account } : {})
      }
    }
    return {
      state: 'waiting',
      userCode: flow.userCode,
      verificationUri: flow.verificationUri,
      expiresAt: flow.expiresAt,
      interval: flow.interval,
      ...(persisted.serverId ? { serverId: persisted.serverId } : {}),
      ...(persisted.account ? { account: persisted.account } : {})
    }
  }

  if (flow?.kind === 'failed') {
    return {
      state: 'failed',
      failure: flow.failure,
      error: flow.error,
      ...(persisted.serverId ? { serverId: persisted.serverId } : {}),
      ...(persisted.account ? { account: persisted.account } : {})
    }
  }

  if (persisted.signIn === 'signed-in' && persisted.serverId) {
    return {
      state: 'connected',
      serverId: persisted.serverId,
      ...(persisted.account ? { account: persisted.account } : {})
    }
  }

  if (persisted.signIn === 'lost' && persisted.serverId) {
    return {
      state: 'expired',
      serverId: persisted.serverId,
      ...(persisted.account ? { account: persisted.account } : {}),
      error: 'GitHub 登录已过期，请重新登录。'
    }
  }

  return {
    state: 'disconnected',
    ...(persisted.serverId ? { serverId: persisted.serverId } : {})
  }
}

/** Cancels any active device flow and clears any prior failure state, returning persisted status. */
export async function cancelGitHubDeviceFlow(folder = mcpHostListFolder()): Promise<GitHubStatus> {
  const key = folderKey(folder)
  const flow = flows.get(key)
  if (flow) {
    if (flow.kind === 'starting' || flow.kind === 'waiting') {
      flow.controller.abort()
    }
    flows.delete(key)
  }
  return githubDeviceFlowStatus(folder)
}

/** Cancels any active device flow, removes the GitHub MCP entry & sealed credentials, and cuts relay calls. */
export async function disconnectGitHub(folder = mcpHostListFolder()): Promise<GitHubStatus> {
  const key = folderKey(folder)
  const flow = flows.get(key)
  if (flow) {
    if (flow.kind === 'starting' || flow.kind === 'waiting') {
      flow.controller.abort()
    }
    flows.delete(key)
  }
  const endpoints = currentEndpoints()
  const persisted = await readPersistedGitHub(folder, endpoints.mcpUrl)
  if (persisted.serverId) {
    await removeMcpServer(persisted.serverId, folder)
    announceBotToolSignInChanged(folder)
  }
  return { state: 'disconnected' }
}

/** Waits for the currently active polling loop (if any) to settle; for deterministic tests. */
export async function settleGitHubDeviceFlowForTests(folder: string): Promise<void> {
  const flow = flows.get(folderKey(folder))
  if (flow?.kind === 'waiting') {
    await flow.done
  }
}
