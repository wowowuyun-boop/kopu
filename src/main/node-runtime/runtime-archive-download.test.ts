import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { downloadVerifiedArchive, ReleaseMismatchError } from './runtime-archive-download'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'kopu-download-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

function fixture() {
  const archive = {
    label: 'asset',
    url: 'https://example.invalid/a',
    archiveSha256: createHash('sha256').update('abcdef').digest('hex'),
    archiveBytes: 6,
    maxArchiveBytes: 6,
    partialPath: join(dir, 'partial')
  }
  const requests: Headers[] = []
  async function run(name: string, responses: Response[]) {
    const file = join(dir, name)
    await downloadVerifiedArchive(
      archive,
      file,
      async (_, init) => {
        requests.push(new Headers(init?.headers))
        return responses.shift()!
      },
      undefined,
      responses.slice(1).map(() => 0)
    )
    return readFile(file, 'utf8')
  }
  return { run, requests }
}

const prefix = (etag = '"v1"') => new Response('abc', { headers: { etag } })
const suffix = (etag = '"v1"', range = 'bytes 3-5/6', body = 'def') =>
  new Response(body, { status: 206, headers: { etag, 'content-range': range } })

it('resumes after the retry budget is exhausted and verifies the entire archive', async () => {
  const { run, requests } = fixture()
  await expect(run('first', [prefix()])).rejects.toThrow('interrupted')
  expect(await run('second', [suffix()])).toBe('abcdef')
  expect(requests[1]?.get('range')).toBe('bytes=3-')
  expect(requests[1]?.get('if-range')).toBe('"v1"')
})

it.each(['changed', 'wrong start', 'unsatisfiable', 'ignored', 'weak'])(
  'restarts safely for %s',
  async (reason) => {
    const { run, requests } = fixture()
    const replies = [prefix(reason === 'weak' ? 'W/"v1"' : '"v1"')]
    if (reason === 'changed') {
      replies.push(suffix('"v2"'))
    }
    if (reason === 'wrong start') {
      replies.push(suffix('"v1"', 'bytes 2-5/6'))
    }
    if (reason === 'unsatisfiable') {
      replies.push(new Response(null, { status: 416 }))
    }
    replies.push(new Response('abcdef'))
    expect(await run('asset', replies)).toBe('abcdef')
    expect(requests.at(-1)?.has('range')).toBe(reason === 'ignored')
  }
)

it('rejects a corrupt suffix even with a matching validator and length', async () => {
  const { run } = fixture()
  await expect(
    run('asset', [prefix(), suffix('"v1"', 'bytes 3-5/6', 'xyz')])
  ).rejects.toBeInstanceOf(ReleaseMismatchError)
})
