import { useEffect, useState } from 'react'
import type { AgentImageConvertResponse } from '@/components/native-chat/attachments/intake/conversion/agent-image-convert.worker'
import { userNamedFileAccess } from '@/lib/files/access/local-file-access'
import { lumaFileBytes } from './files/use-office-file'

export type LumaFileRead =
  | { state: 'loading' }
  | { state: 'gone' }
  | { state: 'failed' }
  | {
      state: 'ready'
      /** Text as it is, or base64 for anything else. */
      content: string
      isBinary: boolean
      /** An address the page can load a large picture, PDF or clip from. */
      url: string | null
      mimeType: string | undefined
      size: number | undefined
    }

/** `pressed`: the owner opened it, so it may lie anywhere on this computer; what only shows by itself may not. */
export async function readLumaFile(path: string, pressed = false): Promise<LumaFileRead> {
  try {
    const read = await window.api.fs.readFile({ filePath: path, rangePreview: true, ...(pressed ? { access: userNamedFileAccess() } : {}) })
    return {
      state: 'ready',
      content: read.content,
      isBinary: read.isBinary,
      url:
        read.mediaUrl ??
        (read.isBinary && read.content && read.mimeType
          ? `data:${read.mimeType};base64,${read.content}`
          : null),
      mimeType: read.mimeType,
      size: read.size
    }
  } catch (error) {
    const there = await window.api.shell.pathExists(path).catch(() => true)
    if (there) {
      console.warn('[luma] a file could not be read', error)
    }
    return { state: there ? 'failed' : 'gone' }
  }
}

/** A file the owner opened. `again`: change it to read it once more. */
export function useLumaFile(path: string, again = 0): LumaFileRead {
  const [read, setRead] = useState<{ key: string; file: LumaFileRead }>({
    key: '',
    file: { state: 'loading' }
  })
  const key = `${again}:${path}`
  useEffect(() => {
    let gone = false
    void readLumaFile(path, true).then((file) => {
      if (!gone) {
        setRead({ key: `${again}:${path}`, file })
      }
    })
    return () => {
      gone = true
    }
  }, [path, again])
  return read.key === key ? read.file : { state: 'loading' }
}

/** Pictures from phones and scanners, which a page can't draw as they are: made into one it can, in a worker of its own. */
const FOREIGN = /\.(heic|heif|tiff?)$/i
const FOREIGN_MS = 60_000
async function foreignPicture(path: string, pressed: boolean): Promise<string | false> {
  const bytes = await lumaFileBytes(path, 64 * 1024 * 1024, pressed)
  if (typeof bytes === 'string') {
    return false
  }
  const worker = new Worker(
    new URL('../../components/native-chat/attachments/intake/conversion/agent-image-convert.worker.ts', import.meta.url),
    { type: 'module' }
  )
  try {
    return await new Promise<string | false>((done) => {
      const timer = window.setTimeout(() => done(false), FOREIGN_MS)
      worker.onerror = () => done(false)
      worker.onmessage = ({ data }: MessageEvent<AgentImageConvertResponse>) => {
        window.clearTimeout(timer)
        done(data.ok ? URL.createObjectURL(new Blob([data.jpeg], { type: 'image/jpeg' })) : false)
      }
      const buffer = bytes.slice().buffer
      worker.postMessage(buffer, [buffer])
    })
  } finally {
    worker.terminate()
  }
}

const isWeb = (path: string): boolean => /^(?:https?|data|blob):/i.test(path)

/** An address for a picture on this computer or the web; null while it loads, `false` when it can't. */
export function usePicture(path: string, pressed = false): string | null | false {
  const web = isWeb(path)
  const [read, setRead] = useState<{ path: string; url: string | false } | null>(null)
  useEffect(() => {
    if (web) {
      return
    }
    let gone = false
    if (FOREIGN.test(path)) {
      let made: string | false = false
      void foreignPicture(path, pressed).then((url) => {
        made = url
        if (!gone) {
          setRead({ path, url })
        } else if (url) {
          URL.revokeObjectURL(url)
        }
      })
      return () => {
        gone = true
        if (made) {
          URL.revokeObjectURL(made)
        }
      }
    }
    void readLumaFile(path, pressed).then((file) => {
      if (!gone) {
        const url =
          file.state !== 'ready'
            ? false
            : (file.url ??
              // An SVG is read as text.
              (file.content && /\.svg$/i.test(path)
                ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(file.content)}`
                : false))
        setRead({ path, url })
      }
    })
    return () => {
      gone = true
    }
  }, [path, web, pressed])
  return web ? path : read?.path === path ? read.url : null
}
