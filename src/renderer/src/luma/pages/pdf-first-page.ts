import * as pdfjsLib from 'pdfjs-dist'
import { userNamedFileAccess } from '@/lib/files/access/local-file-access'
import { buildPdfJsDocumentOptions } from '@/components/editor/pdf/pdf-js-document-options'
import { createOrcaMediaRangeTransport } from '@/components/editor/pdf/pdf-orca-media-range-transport'
import type { LumaTrouble } from '../open/files/trouble-words'
import { readLumaFile } from '../open/read-file'

const bytesOf = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (sign) => sign.charCodeAt(0))

async function open(path: string, pressed: boolean): Promise<ReturnType<typeof pdfjsLib.getDocument>> {
  // The viewer sets up the reader's worker as it loads.
  await import('@/components/editor/pdf/PdfViewer')
  const read = await readLumaFile(path, pressed)
  if (read.state !== 'ready') {
    throw new Error('not readable')
  }
  const source =
    read.url && !read.content && read.size
      ? { range: createOrcaMediaRangeTransport(read.url, read.size, () => undefined) }
      : { data: bytesOf(read.content) }
  return pdfjsLib.getDocument(buildPdfJsDocumentOptions(source, document.baseURI))
}

/** Whether a PDF opens at all; null when it does. */
export async function pdfTrouble(path: string): Promise<LumaTrouble | null> {
  try {
    if ((await window.api.fs.stat({ filePath: path, access: userNamedFileAccess() })).size === 0) {
      return 'empty'
    }
    const task = await open(path, true)
    try {
      await task.promise
      return null
    } finally {
      await task.destroy()
    }
  } catch (error) {
    return error instanceof Error && error.name === 'PasswordException' ? 'locked' : 'broken'
  }
}

/** Draws the first page `width` wide, twice as fine. The reader is let go again at once. */
export async function drawFirstPage(
  path: string,
  canvas: HTMLCanvasElement | null,
  width: number,
  gone: () => boolean
): Promise<void> {
  if (!canvas) {
    throw new Error('nowhere to draw')
  }
  const task = await open(path, false)
  try {
    const page = await (await task.promise).getPage(1)
    if (gone()) {
      return
    }
    const plain = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: (width / plain.width) * 2 })
    canvas.width = viewport.width
    canvas.height = viewport.height
    await page.render({ canvas, viewport }).promise
  } finally {
    await task.destroy()
  }
}
