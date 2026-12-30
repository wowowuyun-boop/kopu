// Reload changed credentials on the next start without interrupting busy turns.
import { agentModelCatalogStore } from '../native-chat/agent-model-catalog/agent-model-catalog-store'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'

export const refreshDshRuntime = (): Promise<void> => refreshKeyedRuntime('dsh')

export async function refreshKeyedRuntime(agent: 'dsh' | 'claude'): Promise<void> {
  agentModelCatalogStore.expireAgent(agent)
  const host = getStructuredAgentSessionHost()
  if (!host) {
    return
  }
  const ids = host.loadedSessionIds().filter((id) => host.sessionAgent(id) === agent)
  await Promise.allSettled(
    ids.map((id) =>
      host.releaseIdleSession(id, true).catch((error: unknown) => {
        console.warn('[luma] an idle chat kept its previous config:', error)
      })
    )
  )
}
