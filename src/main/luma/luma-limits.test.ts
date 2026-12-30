import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { agentSessionFailureFact } from '../../shared/agent-session/failures/agent-session-failure'
import { agentJournalItemKey, agentJournalSubmissionKey } from '../../shared/agent-session/journal/agent-session-journal-item-key'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../shared/agent-session/journal/agent-session-journal-types'
import { GUESS_WAITS_MS, LUMA_CONTINUE_MESSAGE, withGuessedReset } from '../../shared/luma/limit-waits'
import { watchBotTurnEnds } from '../bots/bot-run-turn-watch'
import {
  HOST_TEST_NOW as NOW,
  HOST_TEST_SESSION as SESSION
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import {
  createQueuedMessageTestRig,
  type QueuedMessageTestRig
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { appendFailedTurn } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-usage-limited-turn.test-fixture'
import { pastLimit } from './luma-limits'

const MINUTE = 60_000
const RESET = NOW + 60 * MINUTE
/** Orca lets a reset settle this long before it goes on. */
const SETTLED = 20_000
let rig: QueuedMessageTestRig | undefined
beforeEach(() => void vi.stubEnv('LUMA_ROOT', 'luma'))
afterEach(async () => {
  await rig?.dispose()
  rig = undefined
  vi.unstubAllEnvs()
})

/** One chat on Orca's real host and journal, with a clock moved by hand and an agent that never answers by itself. */
async function limitedChat() {
  let clock = NOW
  const state = { on: true, left: false }
  const current = await createQueuedMessageTestRig({
    now: () => clock,
    restartable: true,
    usageLimitAutoContinue: {
      isEnabled: () => state.on,
      isSupersededRun: () => state.left,
      isWorkspaceAsleep: () => false,
      subscribe: () => () => {}
    }
  })
  rig = current
  const { host, store } = current
  await eventually(() => expect(host.collaboratorsForTests().sessions.get(SESSION)?.child?.phase).toBe('ready'))
  await store.setSessionTabVisibility(SESSION, true)
  const { journal } = await host.conversation(SESSION)
  const fence = (): number => store.getRecord(SESSION)!.lease.runtimeFence
  const known = new Set<string>()
  return {
    current,
    host,
    store,
    journal,
    state,
    /** The turn `opener` began ended for want of quota. */
    runsOut: async (at: number, resetsAt: number | null, opener?: string, { window, from }: { window?: 'credits'; from?: number } = {}) => {
      const name = `out-${at}`
      await appendFailedTurn(
        journal,
        { fence: fence(), name, at, ...(from === undefined ? {} : { from }), ...(opener ? { userItemId: agentJournalSubmissionKey(opener) } : {}) },
        agentSessionFailureFact('usageLimitReached', {
          usageLimit: { ...(resetsAt === null ? {} : { resetsAt }), ...(window ? { window } : {}) }
        })
      )
      return agentJournalItemKey({ provider: 'orca', clientMessageId: name })
    },
    /** Moves the clock and lets Orca look once; the id of a continue it sent just then. */
    at: async (time: number): Promise<string | null> => {
      clock = time
      await host.usageLimitContinue.tick()
      const sent = (await journal.reads.pendingSubmissions()).filter(({ origin, clientMessageId }) => origin === 'host' && !known.has(clientMessageId))
      sent.forEach(({ clientMessageId }) => known.add(clientMessageId))
      expect(sent.length).toBeLessThan(2)
      return sent[0]?.clientMessageId ?? null
    },
    accepted: async (id: string) => {
      await eventually(async () => expect((await current.submission(id))?.handedOverAt).toBeDefined())
      await current.settleAccepted(id, `went-${id}`)
    },
    /** The turn a continue began ended as asked. */
    ends: (id: string, at: number) =>
      journal.appendItem(
        { provider: 'orca', clientMessageId: `done-${at}` },
        { kind: 'turn', turnId: `done-${at}`, userItemId: agentJournalSubmissionKey(id), state: 'completed', outcome: 'success', startedAt: at, completedAt: at },
        { fence: fence(), turnScope: AGENT_JOURNAL_THREAD_SCOPE }
      ),
    shown: async () => host.usageLimitContinue.readState(SESSION, await journal.reads.usageLimitCut())
  }
}

it('goes on once when the time comes, in the owner’s language, and not again after that', async () => {
  const chat = await limitedChat()
  await chat.runsOut(NOW, RESET)
  expect(await chat.at(RESET - 1)).toBeNull()
  expect(await chat.shown()).toMatchObject({ state: 'scheduled', resetsAt: RESET })
  const id = await chat.at(RESET + SETTLED)
  expect(id).not.toBeNull()
  expect(JSON.stringify(await chat.journal.reads.submissionBody(id!))).toContain(LUMA_CONTINUE_MESSAGE.slice(0, 20))
  expect(await chat.at(RESET + 2 * SETTLED)).toBeNull()
  await chat.accepted(id!)
  await chat.ends(id!, RESET + MINUTE)
  expect(await chat.at(RESET + 24 * 60 * MINUTE)).toBeNull()
})

it.each(['called off', 'spoken to', 'another model', 'switched off', 'closed'])('stays put once it was %s', async (why) => {
  const chat = await limitedChat()
  const turnItemId = await chat.runsOut(NOW, RESET)
  await chat.at(NOW + MINUTE)
  if (why === 'called off') {
    await chat.host.usageLimitContinue.cancel({ sessionId: SESSION, turnItemId, resetsAt: RESET })
    expect(await chat.shown()).toMatchObject({ state: 'cancelled' })
  } else if (why === 'spoken to') {
    expect(await chat.current.send('换件事做').result).toMatchObject({ ok: true })
  } else if (why === 'another model') {
    chat.state.left = true
    await chat.at(NOW + 2 * MINUTE)
    // Written down, so it holds when Lumako is opened anew and knows nothing of the change.
    chat.state.left = false
  } else if (why === 'switched off') {
    chat.state.on = false
  } else {
    await chat.store.setSessionTabVisibility(SESSION, false)
  }
  expect(await chat.at(RESET + SETTLED)).toBeNull()
  expect(await chat.at(RESET + 60 * MINUTE)).toBeNull()
})

it('goes on a second time when it ran out only after hours of work', async () => {
  const chat = await limitedChat()
  await chat.runsOut(NOW, RESET)
  const first = (await chat.at(RESET + SETTLED))!
  await chat.accepted(first)
  const again = RESET + 5 * 60 * MINUTE
  await chat.runsOut(RESET + 4 * 60 * MINUTE, again, first, { from: RESET + MINUTE })
  expect(await chat.at(again - MINUTE)).toBeNull()
  expect(await chat.at(again + SETTLED)).not.toBeNull()
})

it('goes no further when it runs out again right after the reset', async () => {
  const chat = await limitedChat()
  await chat.runsOut(NOW, RESET)
  const first = (await chat.at(RESET + SETTLED))!
  await chat.accepted(first)
  const again = RESET + 5 * 60 * MINUTE
  await chat.runsOut(RESET + MINUTE, again, first)
  expect(await chat.at(RESET + 2 * MINUTE)).toBeNull()
  expect(await chat.shown()).toMatchObject({ state: 'failed', soon: true })
  expect(await chat.at(again + SETTLED)).toBeNull()
})

it('tries at growing distances when nobody says when, then leaves it to the owner', async () => {
  const chat = await limitedChat()
  let at = NOW
  let opener: string | undefined
  for (const wait of GUESS_WAITS_MS) {
    await chat.runsOut(at, null, opener)
    expect(await chat.at(at + wait - 1)).toBeNull()
    expect(await chat.shown()).toMatchObject({ state: 'scheduled', guessed: true, resetsAt: at + wait })
    at += wait + SETTLED
    opener = (await chat.at(at)) ?? undefined
    expect(opener).toBeDefined()
    await chat.accepted(opener!)
    at += 1_000
  }
  await chat.runsOut(at, null, opener)
  expect(await chat.at(at + 24 * 60 * MINUTE)).toBeNull()
  expect((await chat.shown())?.state).not.toBe('scheduled')
})

it('waits for no clock when money ran out', async () => {
  const chat = await limitedChat()
  await chat.runsOut(NOW, null, undefined, { window: 'credits' })
  expect(await chat.at(NOW + 12 * 60 * MINUTE)).toBeNull()
  expect(await chat.shown()).toBeUndefined()
  expect(withGuessedReset({ turnItemId: 't', turnEndedAt: NOW, chain: 0 }).resetsAt).toBe(NOW + GUESS_WAITS_MS[0]!)
})

it('keeps a timed run open through its limit, and ends it with what the continue said', async () => {
  const chat = await limitedChat()
  const sent = chat.current.send('整理这周的账')
  expect(await sent.result).toMatchObject({ ok: true })
  await chat.accepted(sent.id)
  await chat.runsOut(NOW + 1_000, RESET, sent.id)
  const submission = (await chat.current.submission(sent.id))!
  const send = { sessionId: SESSION, clientMessageId: sent.id, fingerprint: submission.payloadFingerprint }
  const ended = await watchBotTurnEnds(chat.host).next(send)
  expect(ended).toMatchObject({ outcome: 'failure' })
  let over: unknown = null
  const whole = pastLimit(chat.host, { send, ended }, async () => watchBotTurnEnds(chat.host)).then((end) => (over = end))
  await chat.at(NOW + 2 * MINUTE)
  expect(over).toBeNull()
  const id = (await chat.at(RESET + SETTLED))!
  await chat.accepted(id)
  await chat.ends(id, RESET + MINUTE)
  await vi.waitFor(() => expect(over).toMatchObject({ outcome: 'success' }), 15_000)
  await whole
}, 30_000)
