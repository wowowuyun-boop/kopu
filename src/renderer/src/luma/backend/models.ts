// 这个账号现在能用哪些模型、每个能想多细：直接问后台。上游的钩子不问 DeepSeek，那里就一直只有「自动」。
import { useEffect, useState } from 'react'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import type { AgentSessionModelCatalogResult } from '../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { BotAgent } from '../../../../shared/bot-types'
import { KEYS_CHANGED, LUMA_HOME } from './luma-calls'

/** Right after a start nobody has asked the account yet; its first chat brings the list. */
const AGAIN_MS = 2_500
const TRIES = 24

/** Empty until the account has said, and when it never does. `agent` null: nobody is asked. `model`: the one in use,
 *  asked about by itself when the list came without how hard it can think. */
export function useLumaModels(agent: BotAgent | null, model?: string): readonly AgentSessionModelOption[] {
  const [models, setModels] = useState<{ agent: BotAgent; list: readonly AgentSessionModelOption[] } | null>(null)
  const [refreshSeq, setRefreshSeq] = useState(0)
  useEffect(() => {
    if (agent !== 'dsh' && agent !== 'claude') {
      return
    }
    const onChanged = (): void => setRefreshSeq((seq) => seq + 1)
    window.addEventListener(KEYS_CHANGED, onChanged)
    return () => window.removeEventListener(KEYS_CHANGED, onChanged)
  }, [agent])
  useEffect(() => {
    if (agent === null) {
      return
    }
    let gone = false
    let timer = 0
    const read = async (wait: boolean, tries = TRIES, selectedModel?: string): Promise<void> => {
      const catalog = await callStructuredAgentSession<AgentSessionModelCatalogResult>(
        LUMA_HOME,
        'agentSession.modelCatalog',
        { agent, ...(selectedModel ? { selectedModel } : {}), ...(wait ? { waitForListing: true } : {}) }
      )
      if (gone) {
        return
      }
      if (catalog.origin !== 'unknown') {
        setModels({ agent, list: catalog.models })
      }
      if (catalog.listingInProgress || catalog.waitExpired) {
        await read(true, tries, selectedModel)
      } else if (catalog.origin === 'unknown') {
        if (tries > 0) {
          timer = window.setTimeout(() => start(tries - 1), AGAIN_MS)
        }
      } else if (!selectedModel && catalog.models.some(({ id, effortsKnown }) => id === model && effortsKnown === false)) {
        await read(false, tries, model)
      }
    }
    const start = (tries: number): void =>
      void read(false, tries).catch((error: unknown) => console.warn('[luma] models could not be listed', error))
    start(TRIES)
    return () => {
      gone = true
      window.clearTimeout(timer)
    }
  }, [agent, model, refreshSeq])
  return models && models.agent === agent ? models.list : []
}
