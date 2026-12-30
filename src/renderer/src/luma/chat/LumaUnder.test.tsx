// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentSessionQueuedMessage } from '../../../../shared/agent-session/requests/agent-session-queued-message-wire'
import { projectQueuedMessageCards } from '../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import { Waiting } from './LumaUnder'
import { waitingRows } from './waiting-rows'

afterEach(cleanup)

const said = (over: Partial<AgentSessionQueuedMessage> = {}): AgentSessionQueuedMessage => ({
  messageId: 'm1',
  position: 1,
  body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '再加一列' }] },
  state: 'waiting',
  ...over
})
const rowOf = (message: AgentSessionQueuedMessage, session: { agentWorking: boolean; queuePaused: boolean }) =>
  waitingRows(projectQueuedMessageCards([message], [], session))[0]

it('tells words that will go out from words that stand still', () => {
  expect(rowOf(said(), { agentWorking: true, queuePaused: false })).toEqual({ id: 'm1', text: '再加一列', held: false, paused: null })
  expect(rowOf(said(), { agentWorking: false, queuePaused: true })).toMatchObject({ held: false, paused: 'queue' })
  expect(rowOf(said({ paused: true, pausedReason: 'send_failed' }), { agentWorking: false, queuePaused: false })).toMatchObject({ paused: 'one' })
  expect(rowOf(said({ state: 'returned' }), { agentWorking: false, queuePaused: true })).toMatchObject({ held: true, paused: null })
})

it('offers to send on only what stands still, once per press', async () => {
  let done = (): void => {}
  const onSend = vi.fn(() => new Promise<void>((resolve) => (done = resolve)))
  const onTakeBack = vi.fn(async () => {})
  const { rerender } = render(<Waiting held={false} paused={false} onSend={onSend} onTakeBack={onTakeBack} />)
  expect(screen.getByRole('status').textContent).toBe('当前步骤完成后处理撤回')

  rerender(<Waiting held={false} paused onSend={onSend} onTakeBack={onTakeBack} />)
  expect(screen.getByRole('status').textContent).toBe('已暂停发送继续发送撤回')
  const send = screen.getByRole<HTMLButtonElement>('button', { name: '继续发送' })
  fireEvent.click(send)
  fireEvent.click(send)
  expect(onSend).toHaveBeenCalledTimes(1)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '撤回' }).disabled).toBe(true)
  done()
  await waitFor(() => expect(send.disabled).toBe(false))
  expect(onTakeBack).not.toHaveBeenCalled()
})
