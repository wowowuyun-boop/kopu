// 资产的小图：图片、视频、PDF、文档、表格都画真的内容；读不出来就画它的图标。看得见才去读。
import { useEffect, useRef, useState } from 'react'
import { assetKind } from '../../../../shared/luma/asset-kinds'
import type { LumaMadeFile, LumaPeek } from '../../../../shared/luma/views'
import { peekChatFile, peekMadeFile } from '../backend/luma-calls'
import { LumaFileIcon, LumaIcon } from '../icons'
import { readLumaFile, usePicture } from '../open/read-file'

type Shown = { file: LumaMadeFile; /** In the preview: larger, and sound and film can be played. */ large?: boolean; /** On a card in a chat. */ chat?: boolean }

const VIDEO = /\.(mp4|webm|mov|m4v|mkv)$/i
const AUDIO = /\.(mp3|wav|m4a|ogg|flac|aac|opus)$/i
const PAGE = /\.(html?|mhtml?|xhtml)$/i
const PACKED = /\.(zip|7z|rar|tar|gz)$/i
const DRAWN = /\.(png|jpe?g|webp|gif|svg|avif|bmp|ico|heic|heif|tiff?)$/i
/** Past this a picture is only its icon in the grid; opening it still shows it. */
const PICTURE_BYTES = 40 * 1024 * 1024

function Picture({ file }: Shown): React.JSX.Element {
  const src = usePicture(file.path)
  const [bad, setBad] = useState(false)
  return src === false || bad ? (
    <LumaFileIcon path={file.path} />
  ) : src ? (
    <img src={src} alt="" draggable={false} decoding="async" onError={() => setBad(true)} />
  ) : (
    <></>
  )
}

function useMedia(path: string): string | null | false {
  const [url, setUrl] = useState<string | null | false>(null)
  useEffect(() => {
    let gone = false
    void readLumaFile(path).then((read) => !gone && setUrl(read.state === 'ready' ? (read.url ?? false) : false))
    return () => {
      gone = true
    }
  }, [path])
  return url
}

function Film({ file, large }: Shown): React.JSX.Element {
  const url = useMedia(file.path)
  const [bad, setBad] = useState(false)
  if (url === false || bad) {
    return <LumaFileIcon path={file.path} />
  }
  return url ? (
    <>
      {/* A moment in, for films that open on black. */}
      <video src={`${url}#t=0.6`} preload="metadata" muted={!large} controls={large} onError={() => setBad(true)} />
      {large ? null : (
        <span className="lm-asset-play">
          <LumaIcon name="play" />
        </span>
      )}
    </>
  ) : (
    <></>
  )
}

function Sound({ file, large }: Shown): React.JSX.Element {
  const url = useMedia(file.path)
  return large && url ? (
    <audio src={url} controls />
  ) : (
    <span className="lm-asset-tile" data-tone="sound">
      <LumaIcon name="sound" />
    </span>
  )
}

function Pdf({ file, large, chat }: Shown): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [bad, setBad] = useState(false)
  useEffect(() => {
    let gone = false
    void import('./pdf-first-page')
      .then(({ drawFirstPage }) => drawFirstPage(file.path, canvas.current, large || chat ? 480 : 260, () => gone))
      .catch((error: unknown) => {
        console.warn('[luma] a PDF could not be drawn', error)
        if (!gone) {
          setBad(true)
        }
      })
    return () => {
      gone = true
    }
  }, [file.path, large, chat])
  return bad ? <LumaFileIcon path={file.path} /> : <canvas ref={canvas} className="lm-asset-sheet" />
}

function Peek({ file, chat }: Shown): React.JSX.Element {
  const [peek, setPeek] = useState<LumaPeek | 'none' | null>(null)
  useEffect(() => {
    let gone = false
    ;(chat ? peekChatFile : peekMadeFile)(file.path).then(
      (next) => !gone && setPeek(next ?? 'none'),
      () => !gone && setPeek('none')
    )
    return () => {
      gone = true
    }
  }, [file.path, file.at, chat])
  if (peek === null) {
    return <></>
  }
  if (peek === 'none') {
    return <LumaFileIcon path={file.path} />
  }
  return peek.kind === 'table' ? (
    <table className="lm-asset-table">
      <tbody>
        {peek.rows.map((row, at) => (
          <tr key={at}>
            {row.map((cell, column) => (
              <td key={column}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ) : (
    <span className="lm-asset-page">
      <strong>{peek.lines[0]}</strong>
      {peek.lines.slice(1).join('\n')}
    </span>
  )
}

function Drawn(props: Shown): React.JSX.Element {
  const { path, size, exists } = props.file
  const kind = assetKind(path)
  if (!exists) {
    return <LumaFileIcon path={path} />
  }
  if (kind === 'picture') {
    return DRAWN.test(path) && (props.large || (size ?? 0) <= PICTURE_BYTES) ? <Picture {...props} /> : <LumaFileIcon path={path} />
  }
  if (kind === 'media') {
    return VIDEO.test(path) ? <Film {...props} /> : AUDIO.test(path) ? <Sound {...props} /> : <LumaFileIcon path={path} />
  }
  if (kind === 'tool') {
    return (
      <span className="lm-asset-tile" data-tone={PAGE.test(path) ? 'page' : undefined}>
        <LumaIcon name={PAGE.test(path) ? 'globe' : 'box'} />
      </span>
    )
  }
  if (kind === 'source') {
    return <span className="lm-asset-code">{PACKED.test(path) ? path.split('.').pop()!.toUpperCase() : '{ }'}</span>
  }
  return /\.pdf$/i.test(path) ? <Pdf {...props} /> : <Peek {...props} />
}

export function AssetThumb({ file, large, chat }: Shown): React.JSX.Element {
  const box = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(large === true)
  useEffect(() => {
    const element = box.current
    if (near || !element) {
      return
    }
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true)
        }
      },
      { rootMargin: '200px' }
    )
    watch.observe(element)
    return () => watch.disconnect()
  }, [near])
  return (
    <span ref={box} className="lm-asset-thumb" data-large={large ? '' : undefined}>
      {near ? <Drawn key={`${file.path}:${file.at}`} file={file} large={large} chat={chat} /> : null}
    </span>
  )
}
