import { useCallback, useEffect, useRef, useState } from 'react'
import { readRuntimeFileBytes } from '@/runtime/files/reads/runtime-paged-file-read'
import { userNamedFileAccess } from '@/lib/files/access/local-file-access'
import type { Sheet } from '../../../../../shared/luma/files/sheets'
import type { Slides } from '../../../../../shared/luma/files/slides'
import type { WordText } from '../../../../../shared/luma/files/word'
import type { LumaReadAnswer, LumaReadAsk } from './file-reader.worker'
import type { LumaTrouble } from './trouble-words'

const FILE_BYTES = 80 * 1024 * 1024
/** Longer than any honest file of that size takes. */
const PATIENCE_MS = 40_000

export type LumaBook = { names: readonly string[]; at: number; sheet: Sheet | LumaTrouble | null }
export type LumaOfficeRead =
  | { state: 'opening' }
  | { state: 'trouble'; kind: LumaTrouble }
  | { state: 'book'; book: LumaBook; turn: (at: number) => void }
  | { state: 'word'; word: WordText }
  | { state: 'slides'; slides: Slides }

/** A whole file's bytes, or why there are none. */
export async function lumaFileBytes(path: string, most = FILE_BYTES, pressed = true): Promise<Uint8Array<ArrayBuffer> | LumaTrouble> {
  try {
    const read = await readRuntimeFileBytes({ target: { kind: 'local' }, filePath: path, ...(pressed ? { access: userNamedFileAccess() } : {}) }, most)
    return read.kind === 'ok' ? read.bytes : read.kind === 'too_large' ? 'huge' : 'failed'
  } catch (error) {
    const there = await window.api.shell.pathExists(path).catch(() => true)
    if (there) {
      console.warn('[luma] a file could not be read', error)
    }
    return there ? 'failed' : 'gone'
  }
}

/** One table, Word file or presentation, read by a worker of its own that goes when the file is closed. */
export function useOfficeFile(path: string): LumaOfficeRead {
  const [read, setRead] = useState<LumaOfficeRead>({ state: 'opening' })
  const worker = useRef<Worker | null>(null)
  const timer = useRef(0)

  const turn = useCallback((at: number) => {
    setRead((now) => (now.state === 'book' ? { ...now, book: { ...now.book, at, sheet: null } } : now))
    worker.current?.postMessage({ sheet: at } satisfies LumaReadAsk)
  }, [])

  useEffect(() => {
    let gone = false
    setRead({ state: 'opening' })
    const stop = (): void => {
      window.clearTimeout(timer.current)
      worker.current?.terminate()
      worker.current = null
    }
    const fail = (kind: LumaTrouble): void => {
      stop()
      if (!gone) {
        setRead({ state: 'trouble', kind })
      }
    }
    void lumaFileBytes(path).then((bytes) => {
      if (gone) {
        return
      }
      if (typeof bytes === 'string') {
        fail(bytes)
        return
      }
      const own = new Worker(new URL('./file-reader.worker.ts', import.meta.url), { type: 'module' })
      worker.current = own
      timer.current = window.setTimeout(() => fail('huge'), PATIENCE_MS)
      own.onerror = () => fail('broken')
      own.onmessage = ({ data }: MessageEvent<LumaReadAnswer>) => {
        window.clearTimeout(timer.current)
        if (gone) {
          return
        }
        if (data.is === 'book') {
          setRead({ state: 'book', turn, book: { names: data.names, at: data.at, sheet: data.sheet } })
        } else if (data.is === 'sheet' || (data.is === 'trouble' && data.at !== undefined)) {
          const { at } = data
          const sheet = data.is === 'sheet' ? data.sheet : data.kind
          // One turned away from meanwhile is not shown.
          setRead((now) => (now.state === 'book' && now.book.at === at ? { ...now, book: { ...now.book, sheet } } : now))
        } else if (data.is === 'trouble') {
          fail(data.kind)
        } else {
          setRead(data.is === 'word' ? { state: 'word', word: data.word } : { state: 'slides', slides: data.slides })
          stop()
        }
      }
      const buffer = bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer
      own.postMessage({ open: buffer, path } satisfies LumaReadAsk, [buffer])
    })
    return () => {
      gone = true
      stop()
    }
  }, [path, turn])
  return read
}

/** Addresses for the pictures inside a file, let go with it. */
export function usePictures(pictures: Record<string, { type: string; bytes: Uint8Array }>): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({})
  useEffect(() => {
    const made = Object.fromEntries(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Copied out of the worker, never shared.
      Object.entries(pictures).map(([name, { type, bytes }]) => [name, URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }))])
    )
    setUrls(made)
    return () => Object.values(made).forEach((url) => URL.revokeObjectURL(url))
  }, [pictures])
  return urls
}
