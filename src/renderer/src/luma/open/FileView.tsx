import { Suspense, useEffect, useState } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { userNamedFileAccess } from '@/lib/files/access/local-file-access'
import { NativeChatPacedMarkdown } from '@/components/native-chat/markdown/NativeChatPacedMarkdown'
import { NativeChatCodeBlock } from '@/components/native-chat/markdown/code/NativeChatCodeBlock'
import { MAX_FILE_RANGE_READ_BYTES } from '../../../../shared/file-content/file-range-read'
import { textOfStart } from '../../../../shared/luma/files/text'
import { lumaFileRuns, lumaPreview } from './file-kinds'
import { FileTrouble, Opening } from './files/FileTrouble'
import { PackedView } from './files/PackedView'
import { SheetView } from './files/SheetView'
import { SlidesView } from './files/SlidesView'
import type { LumaTrouble } from './files/trouble-words'
import { useOfficeFile } from './files/use-office-file'
import { WordView } from './files/WordView'
import type { LumaPlace } from './open-actions'
import { useLumaFile, usePicture } from './read-file'

const PdfViewer = lazy(() => import('@/components/editor/pdf/PdfViewer'))

const CHARS = 400_000
/** Of a long text only the beginning is read: enough for more than is shown. */
const START_BYTES = 6 * MAX_FILE_RANGE_READ_BYTES

type Shown = { path: string; place: LumaPlace; onAgain: () => void }

export function FileView({ path, place }: { path: string; place: LumaPlace }): React.JSX.Element {
  const [again, setAgain] = useState(0)
  const kind = lumaPreview(path)
  const shown: Shown = { path, place, onAgain: () => setAgain(again + 1) }
  return (
    <div key={again} className="lm-view" data-kind={kind ?? undefined}>
      {kind === null ? (
        <FileTrouble {...shown} kind={lumaFileRuns(path) ? 'program' : 'unknown'} />
      ) : kind === 'image' ? (
        <Picture {...shown} />
      ) : kind === 'office' ? (
        <Office {...shown} />
      ) : kind === 'packed' ? (
        <PackedView {...shown} />
      ) : kind === 'text' || kind === 'markdown' || kind === 'page' ? (
        <Words {...shown} />
      ) : (
        <Media {...shown} />
      )}
    </div>
  )
}

function Picture({ path, ...rest }: Shown): React.JSX.Element {
  const src = usePicture(path, true)
  const [bad, setBad] = useState(false)
  const trouble = useTrouble(path, src === false || bad)
  return trouble ? (
    <FileTrouble path={path} {...rest} kind={trouble} />
  ) : src ? (
    <img className="lm-view-img" src={src} alt="" onError={() => setBad(true)} />
  ) : (
    <Opening />
  )
}

/** Why something that should have shown did not: not there, nothing in it, or not what it says it is. */
function useTrouble(path: string, bad: boolean, otherwise: LumaTrouble = 'broken'): LumaTrouble | null {
  const [trouble, setTrouble] = useState<LumaTrouble | null>(null)
  useEffect(() => {
    if (!bad) {
      return
    }
    let gone = false
    window.api.fs.stat({ filePath: path, access: userNamedFileAccess() }).then(
      ({ size }) => !gone && setTrouble(size === 0 ? 'empty' : otherwise),
      () => !gone && setTrouble('gone')
    )
    return () => {
      gone = true
    }
  }, [path, bad, otherwise])
  return bad ? trouble : null
}

function Office({ path, ...rest }: Shown): React.JSX.Element {
  const read = useOfficeFile(path)
  switch (read.state) {
    case 'opening':
      return <Opening />
    case 'trouble':
      return <FileTrouble path={path} {...rest} kind={read.kind} />
    case 'book':
      return <SheetView path={path} place={rest.place} book={read.book} turn={read.turn} />
    case 'word':
      return <WordView word={read.word} />
    case 'slides':
      return <SlidesView slides={read.slides} />
  }
}

/** Films, sound and PDFs come as an address the page reads from piece by piece. */
function Media({ path, ...rest }: Shown): React.JSX.Element {
  const kind = lumaPreview(path)
  const file = useLumaFile(path)
  const [bad, setBad] = useState(false)
  const pdf = usePdfTrouble(kind === 'pdf' && file.state === 'ready' ? path : null)
  const silent = useTrouble(path, bad || file.state === 'failed', kind === 'pdf' ? 'broken' : 'silent')
  if (file.state === 'gone' || silent) {
    return <FileTrouble path={path} {...rest} kind={silent ?? 'gone'} />
  }
  if (file.state !== 'ready') {
    return <Opening />
  }
  if (kind === 'pdf') {
    return pdf === undefined ? (
      <Opening />
    ) : pdf ? (
      <FileTrouble path={path} {...rest} kind={pdf} />
    ) : (
      <Suspense fallback={<Opening />}>
        <PdfViewer content={file.content} {...(file.url && !file.content ? { src: file.url, byteSize: file.size } : {})} filePath={path} />
      </Suspense>
    )
  }
  return !file.url ? (
    <FileTrouble path={path} {...rest} kind="silent" />
  ) : kind === 'video' ? (
    <video className="lm-view-img" src={file.url} controls onError={() => setBad(true)} />
  ) : (
    <audio style={{ margin: 'auto', width: 'min(480px, 90%)' }} src={file.url} controls onError={() => setBad(true)} />
  )
}

/** The viewer has its own words for a PDF it can't open; the owner gets Luma's. Undefined while it is tried. */
function usePdfTrouble(path: string | null): LumaTrouble | null | undefined {
  const [trouble, setTrouble] = useState<LumaTrouble | null>()
  useEffect(() => {
    if (!path) {
      return
    }
    let gone = false
    void import('../pages/pdf-first-page')
      .then(({ pdfTrouble }) => pdfTrouble(path))
      .then((next) => !gone && setTrouble(next))
    return () => {
      gone = true
    }
  }, [path])
  return trouble
}

type Start = { text: string; cut: boolean } | LumaTrouble

async function readStart(path: string): Promise<Start> {
  try {
    const { size } = await window.api.fs.stat({ filePath: path, access: userNamedFileAccess() })
    if (size === 0) {
      return 'empty'
    }
    const bytes = new Uint8Array(Math.min(size, START_BYTES))
    for (let at = 0; at < bytes.length; ) {
      const piece = await window.api.fs.readFileChunk({ filePath: path, access: userNamedFileAccess(), offset: at, length: Math.min(MAX_FILE_RANGE_READ_BYTES, bytes.length - at) })
      if (piece.bytesRead === 0) {
        break
      }
      bytes.set(Uint8Array.from(atob(piece.contentBase64), (sign) => sign.charCodeAt(0)), at)
      at += piece.bytesRead
    }
    const text = textOfStart(bytes, bytes.length === size)
    return text === null ? 'broken' : text.trim() ? { text, cut: bytes.length < size } : 'empty'
  } catch (error) {
    if (await window.api.shell.pathExists(path).catch(() => true)) {
      console.warn('[luma] a file could not be read', error)
      return 'failed'
    }
    return 'gone'
  }
}

function Words({ path, ...rest }: Shown): React.JSX.Element {
  const [start, setStart] = useState<Start | null>(null)
  useEffect(() => {
    let gone = false
    void readStart(path).then((next) => !gone && setStart(next))
    return () => {
      gone = true
    }
  }, [path])
  if (start === null) {
    return <Opening />
  }
  if (typeof start === 'string') {
    return <FileTrouble path={path} {...rest} kind={start} />
  }
  const { text, cut } = start
  const long = cut || text.length > CHARS
  if (lumaPreview(path) === 'markdown' && !long) {
    return (
      <div className="lm-view-page">
        <NativeChatPacedMarkdown
          rowKey={path}
          content={text}
          variant="document"
          className="lm-words"
          renderCodeBlock={NativeChatCodeBlock}
          linkifyFilePaths={false}
          streaming={false}
        />
      </div>
    )
  }
  return (
    <>
      <pre className="lm-view-text">{text.slice(0, CHARS)}</pre>
      {long ? <p className="lm-view-foot">内容过长，仅显示部分内容。</p> : null}
    </>
  )
}
