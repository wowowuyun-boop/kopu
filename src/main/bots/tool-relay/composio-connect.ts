import { z } from 'zod'
import { APP_SLUGS, CONNECT_URL, type AppSlug } from '../../../shared/luma/composio'
import { botToolCredentialSource } from '../tool-oauth/bot-tool-credential-source'
import { fetchRelayUpstream, type ReadyAnswer, type RelayFetch } from './bot-tool-relay-upstream'
import { RelayRefusal } from './bot-tool-relay-requests'

const invalid = (): never => {
  throw new RelayRefusal(502, '暂时无法确认服务返回的结果，请稍后重试。')
}

// Fresh client per operation. No agent-supplied transport headers, session or capabilities.
async function connectCall(
  answer: ReadyAnswer,
  send: RelayFetch,
  signal: AbortSignal,
  name: string,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
    import('@modelcontextprotocol/sdk/client/index.js'),
    import('@modelcontextprotocol/sdk/client/streamableHttp.js')
  ])
  const client = new Client({ name: 'Kopu', version: '1' })
  const deadline = AbortSignal.timeout(60000)
  const transport = new StreamableHTTPClientTransport(new URL(answer.url), {
    fetch: async (url, init) => {
      if (String(url) !== answer.url || !/^(POST|DELETE)$/.test(init?.method ?? '')) return invalid()
      const headers = new Headers(init.headers)
      for (const [k, v] of Object.entries(answer.headers)) headers.set(k, v)
      return send(answer.url, {
        ...init,
        headers,
        redirect: 'error',
        signal: AbortSignal.any([signal, deadline, ...(init.signal ? [init.signal] : [])])
      })
    }
  })
  try {
    await client.connect(transport)
    const result = await client.callTool({ name, arguments: args })
    if (result.isError) return invalid()
    const content = z.array(z.object({ type: z.literal('text'), text: z.string() })).min(1)
    const decoded = result.structuredContent ?? JSON.parse(content.parse(result.content)[0].text)
    return z
      .object({ successful: z.literal(true), data: z.record(z.string(), z.unknown()) })
      .parse(decoded).data
  } catch (error) {
    // The kind of failure alone: what came back may be the owner's mail.
    console.warn(
      `[luma] connected app ${name} gave no usable answer: ${error instanceof Error ? error.name : 'unknown'}`
    )
    return invalid()
  } finally {
    // Closing alone leaves the session on their server.
    await transport.terminateSession().catch(() => {})
    await client.close().catch(() => {})
  }
}

const loginHosts: Record<AppSlug, string[]> = {
  gmail: ['accounts.google.com'],
  googlecalendar: ['accounts.google.com'],
  googledrive: ['accounts.google.com'],
  github: ['github.com'],
  slack: ['slack.com'],
  outlook: ['login.microsoftonline.com', 'login.live.com']
}
export function safeLink(raw: string, app: AppSlug) {
  const url = new URL(raw)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    ![
      'connect.composio.dev',
      'backend.composio.dev',
      'accounts.composio.dev',
      'login.composio.dev',
      ...loginHosts[app]
    ].includes(url.hostname)
  )
    return invalid()
  return url.href
}

export async function appConnection(
  key: { folder: string; credentialId: string },
  app?: AppSlug,
  endpoint = CONNECT_URL,
  send = fetchRelayUpstream
): Promise<{ active?: boolean; link?: string; states?: Partial<Record<AppSlug, boolean>> }> {
  const signal = AbortSignal.timeout(30000)
  const answer = await botToolCredentialSource()({ ...key, host: 'local', signal })
  if (answer.kind !== 'ready' || answer.url !== endpoint || !answer.bearer) return invalid()
  if (app) {
    const data = await connectCall(answer, send, signal, 'COMPOSIO_MANAGE_CONNECTIONS', {
      toolkits: [app]
    })
    const result = z
      .object({
        toolkit: z.literal(app),
        status: z.enum(['active', 'initiated', 'failed']),
        redirect_url: z.string().nullish()
      })
      .parse(z.record(z.string(), z.unknown()).parse(data.results)[app])
    if (result.status === 'active') return { active: true }
    if (result.status === 'initiated' && result.redirect_url)
      return { link: safeLink(result.redirect_url, app) }
    return invalid()
  }
  // MANAGE_CONNECTIONS starts consent on a miss. Only search for passive refreshes.
  const data = await connectCall(answer, send, signal, 'COMPOSIO_SEARCH_TOOLS', {
    queries: APP_SLUGS.map((slug) => ({ use_case: 'List recent items in ' + slug })),
    session: { generate_id: true },
    search_strategy: 'tool_search'
  })
  const statuses = z
    .array(z.object({ toolkit: z.string(), has_active_connection: z.boolean() }))
    .parse(data.toolkit_connection_statuses)
  return {
    states: Object.fromEntries(
      APP_SLUGS.flatMap((slug) => {
        const matches = statuses.filter((row) => row.toolkit === slug)
        return matches.length === 1 ? [[slug, matches[0].has_active_connection]] : []
      })
    )
  }
}
