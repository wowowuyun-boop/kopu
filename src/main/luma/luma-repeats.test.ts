import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'

const folder = mkdtempSync(join(tmpdir(), 'luma-repeats-'))
vi.mock('../orca-profiles/profile-storage-paths', () => ({ getProfileUserDataPath: () => folder }))
const { besideRepeats, moveRepeats, noteOffer, noteRefused, refusedBy, repeatOffers } = await import('./luma-repeats')

it('puts nothing of what the owner asked before beside what they say now', async () => {
  for (const said of ['改一下首页文案', '再改一版首页文案', '首页文案换个语气', '首页文案短一点']) {
    expect(await besideRepeats(said, 'chat')).toBeNull()
  }
})

it('keeps what was turned down, for each Bot, also under another id', async () => {
  await noteOffer('改好了。\n[[新建:文案]]')
  expect(await repeatOffers()).toEqual(['文案'])
  await noteRefused('a', '翻译')
  await noteRefused('a', '翻译')
  await moveRepeats('a', 'b')
  expect([await refusedBy('a'), await refusedBy('b')]).toEqual([[], ['翻译']])
})
