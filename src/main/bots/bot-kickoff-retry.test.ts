import { describe, expect, it, vi } from 'vitest'
import type { AgentJournalTurnLifecycle } from '../../shared/agent-session/journal/agent-journal-turn-lifecycle'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../shared/agent-session/journal/agent-session-journal-types'
import { nativeChatKickoffEnded } from '../../shared/bots/bot-first-screen'
import { botKickoffFingerprint, kickoffNeedsRetry, retryBotKickoff } from './bot-kickoff-retry'

function kickoff(
  dispatch: Pick<AgentJournalSubmission, 'dispatchState' | 'reason' | 'recovered'>
): AgentJournalSubmission {
  return {
    clientMessageId: 'kickoff-1',
    fence: 1,
    payloadFingerprint: botKickoffFingerprint('session-1'),
    providerItemId: null,
    submittedAt: 1,
    resolvedAt: 2,
    ...dispatch
  }
}

function turn(state: AgentJournalTurnLifecycle['state']): AgentJournalRenderItem {
  return {
    itemId: 'turn-1',
    revision: 1,
    sequence: 1,
    observedAt: 1,
    body: { kind: 'turn', turnId: 'p1', state }
  }
}

describe('a kickoff whose agent ended before acknowledging it', () => {
  it('ends setup and is sent again, while a send still owed keeps waiting', () => {
    const outlived = kickoff({
      dispatchState: 'unknown',
      reason: 'provider_exited_before_acknowledgement',
      recovered: true
    })
    const owed = kickoff({ dispatchState: 'unknown', reason: 'provider_write_outcome_unknown' })

    expect(
      nativeChatKickoffEnded({ isWorking: false, latestTurn: null, submissions: [outlived] })
    ).toBe(true)
    expect(kickoffNeedsRetry('session-1', { items: [], submissions: [outlived] })).toBe(true)

    expect(
      nativeChatKickoffEnded({ isWorking: false, latestTurn: null, submissions: [owed] })
    ).toBe(false)
    expect(kickoffNeedsRetry('session-1', { items: [], submissions: [owed] }, true)).toBe(false)
  })

  it('waits while a turn still runs, and reads an older host that omits the recovered marker', () => {
    const outlived = kickoff({
      dispatchState: 'unknown',
      reason: 'provider_exited_before_acknowledgement',
      recovered: true
    })
    const running = turn('running')
    expect(kickoffNeedsRetry('session-1', { items: [running], submissions: [outlived] })).toBe(
      false
    )
    expect(
      nativeChatKickoffEnded({
        isWorking: false,
        latestTurn: {
          itemId: running.itemId,
          observedAt: 1,
          turn: { turnId: 'p1', state: 'running' }
        },
        submissions: [outlived]
      })
    ).toBe(false)

    const restarted = kickoff({
      dispatchState: 'unknown',
      reason: 'host_restarted_before_acknowledgement'
    })
    expect(
      nativeChatKickoffEnded({ isWorking: false, latestTurn: null, submissions: [restarted] })
    ).toBe(true)
    expect(kickoffNeedsRetry('session-1', { items: [], submissions: [restarted] })).toBe(true)
  })
})

describe('Kopu', () => {
  it('sends the first hello once a model is there, and never into a chat that has begun', async () => {
    vi.stubEnv('LUMA_ROOT', 'C:\\data')
    const send = vi.fn(async () => {})
    const ask = (sends: { clientMessageId: string; fingerprint: string }[], asked = true) =>
      retryBotKickoff(
        { id: 'b', name: 'b', firstRun: true, chatSessionId: 'session-1' },
        { fingerprints: async () => sends, snapshot: async () => ({ items: [], submissions: [] }), send },
        asked
      )
    expect(await ask([], false)).toBe(false)
    expect(await ask([{ clientMessageId: 'm', fingerprint: 'the owner spoke' }])).toBe(false)
    expect(send).not.toHaveBeenCalled()
    expect(await ask([])).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
    vi.unstubAllEnvs()
  })
})
