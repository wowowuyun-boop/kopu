// What Orca's own queue does with words said before a stop: Lumako only shows it and offers to go on.
import { afterEach, expect, it } from 'vitest'
import { computeAgentSessionPayloadFingerprint } from '../../shared/agent-session/lifecycle/operations/agent-session-mutation-envelope'
import {
  HOST_TEST_SESSION as SESSION,
  hostTestOperationId
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER,
  type QueuedMessageTestRig
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'

let rig: QueuedMessageTestRig | undefined
afterEach(async () => {
  await rig?.dispose()
  rig = undefined
})

async function changeModel(current: QueuedMessageTestRig, value: string): Promise<void> {
  const fields = { key: 'model', value }
  const changed = await current.host.setOption(QUEUED_RIG_CALLER, {
    envelope: {
      sessionId: SESSION,
      clientOperationId: hostTestOperationId(),
      expectedRuntimeFence: current.store.getRecord(SESSION)!.lease.runtimeFence,
      payloadFingerprint: computeAgentSessionPayloadFingerprint({
        method: 'agentSession.setOption',
        sessionId: SESSION,
        fields
      })
    },
    ...fields
  })
  expect(changed).toMatchObject({ ok: true })
}

it.each([false, true])('holds the queue after a stop until it is resumed (model changed: %s)', async (changes) => {
  const current = await createQueuedMessageTestRig({ restartable: true })
  rig = current
  await current.workingSend()
  const next = current.send('再加一列', 'queue-if-active')
  expect(await next.result).toMatchObject({ ok: true, value: { queued: { state: 'waiting' } } })
  expect(await current.queuePause()).toBeNull()
  if (changes) {
    await changeModel(current, 'gpt-5.5')
  }

  expect(await current.stop()).toMatchObject({ ok: true })
  await eventually(async () => expect(await current.queuePause()).toEqual({ reason: 'stopped' }))
  if (changes) {
    await changeModel(current, 'gpt-5.4')
  }
  expect(await current.drafts()).toEqual([{ messageId: next.id, state: 'waiting' }])
  expect(await current.queuePause()).toEqual({ reason: 'stopped' })
  expect(current.dispatch).toHaveBeenCalledTimes(1)

  expect(await current.resume()).toMatchObject({ ok: true })
  await eventually(() => expect(current.dispatch).toHaveBeenCalledTimes(2))
  expect(await current.queuePause()).toBeNull()
})
