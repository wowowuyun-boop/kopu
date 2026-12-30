// Runs an orca command inside the host as one chat would, so ownership, mail and receipts stay Orca's own.
import { randomUUID } from 'node:crypto'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { RpcDispatcher } from '../runtime/rpc/dispatcher'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { structuredAgentSessionPayloadFingerprint } from '../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../shared/orchestration/orchestration-runtime-capabilities'
import { LumaError } from './luma-store'

const dispatchers = new WeakMap<OrcaRuntimeService, Promise<RpcDispatcher>>()

export async function callAsChat<T>(
  runtime: OrcaRuntimeService,
  sessionId: string,
  method: string,
  params: Record<string, unknown>
): Promise<T> {
  let dispatcher = dispatchers.get(runtime)
  if (!dispatcher) {
    // Loaded late: the method registry imports Luma's own methods.
    dispatcher = Promise.all([
      import('../runtime/rpc/dispatcher'),
      import('../runtime/rpc/methods/eager-rpc-method-registry')
    ]).then(
      ([{ RpcDispatcher: Dispatcher }, { DEFAULT_RPC_DISPATCH_CONFIG }]) =>
        new Dispatcher({ runtime, ...DEFAULT_RPC_DISPATCH_CONFIG })
    )
    dispatchers.set(runtime, dispatcher)
  }
  const response = await (
    await dispatcher
  ).dispatch(
    {
      id: randomUUID(),
      authToken: 'luma',
      method,
      params: { ...params, from: `orca_session_id:${sessionId}` },
      orchestrationRequestId: randomUUID(),
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationCompatibilityEvidence: { agentSessionId: sessionId }
    },
    { caller: { kind: 'local-cli' } }
  )
  if (!response.ok) {
    throw new LumaError(response.error.code, response.error.message)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The caller names the called method's own result.
  return response.result as T
}

/** Stops a chat's running turn, its helpers inside it included; false when it was not running. */
export async function stopChatTurn(sessionId: string): Promise<boolean> {
  const host = getStructuredAgentSessionHost()
  const status = host?.hasSession(sessionId) ? host.readStatusSummary(sessionId)?.status : undefined
  if (!host || (status !== 'working' && status !== 'attention')) {
    return false
  }
  await host.cancel(
    { callerKey: 'luma-stop' },
    {
      envelope: {
        sessionId,
        clientOperationId: mintAgentSessionOperationId(Date.now()),
        expectedRuntimeFence: host.deps.store.requireWritableRecord(sessionId).lease.runtimeFence,
        payloadFingerprint: structuredAgentSessionPayloadFingerprint({
          method: 'agentSession.cancel',
          sessionId,
          fields: {}
        })
      }
    }
  )
  return true
}
