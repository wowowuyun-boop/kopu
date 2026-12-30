import { expect, it, vi } from 'vitest'

vi.mock('../orca-profiles/profile-storage-paths', () => ({ getProfileUserDataPath: () => 'unused' }))
const { toldNo } = await import('./luma-remember')

const row = (body: object): never => ({ body }) as never
const asked = (picked: string): never =>
  row({
    kind: 'approval',
    options: [
      { id: 'allow', label: 'Allow', intent: 'allow_once' },
      { id: 'deny', label: 'Deny', intent: 'reject_once' }
    ],
    resolution: { state: 'resolved', selectedOptionId: picked }
  })
const owner = row({ kind: 'message', role: 'user', blocks: [] })

it('knows a turn the owner said no in, and not one before it', () => {
  expect(toldNo({ items: [owner, asked('deny')] })).toBe(true)
  expect(toldNo({ items: [owner, asked('allow')] })).toBe(false)
  expect(toldNo({ items: [owner, asked('deny'), owner] })).toBe(false)
})
