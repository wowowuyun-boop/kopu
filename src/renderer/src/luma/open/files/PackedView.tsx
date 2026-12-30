import { useEffect, useState } from 'react'
import { userNamedFileAccess } from '@/lib/files/access/local-file-access'
import { LumaFileTrouble } from '../../../../../shared/luma/files/file-trouble'
import { listPacked, type PackedEntry } from '../../../../../shared/luma/files/packed'
import { MAX_FILE_RANGE_READ_BYTES } from '../../../../../shared/file-content/file-range-read'
import { LumaFileIcon, LumaIcon } from '../../icons'
import type { LumaPlace } from '../open-actions'
import { sizeWords } from './size-words'
import { FileTrouble, Opening } from './FileTrouble'
import type { LumaTrouble } from './trouble-words'

type List = { entries: readonly PackedEntry[]; count: number }

async function readList(path: string): Promise<List | LumaTrouble> {
  try {
    const { size } = await window.api.fs.stat({ filePath: path, access: userNamedFileAccess() })
    if (size === 0) {
      return 'empty'
    }
    return await listPacked(async (offset, length) => {
      const whole = new Uint8Array(length)
      for (let at = 0; at < length; ) {
        const piece = await window.api.fs.readFileChunk({ filePath: path, access: userNamedFileAccess(), offset: offset + at, length: Math.min(MAX_FILE_RANGE_READ_BYTES, length - at) })
        if (piece.bytesRead === 0) {
          throw new LumaFileTrouble('broken')
        }
        whole.set(Uint8Array.from(atob(piece.contentBase64), (sign) => sign.charCodeAt(0)), at)
        at += piece.bytesRead
      }
      return whole
    }, size)
  } catch (error) {
    if (error instanceof LumaFileTrouble || error instanceof RangeError) {
      return error instanceof LumaFileTrouble ? error.kind : 'broken'
    }
    return (await window.api.shell.pathExists(path).catch(() => true)) ? 'failed' : 'gone'
  }
}

/** A name may try to point outside its folder; here it is only a name, and is shown as one. */
const plainName = (name: string): string =>
  name
    .split('/')
    .filter((step) => step && step !== '.' && step !== '..' && !/^[A-Za-z]:$/.test(step))
    .join('/') || '未命名'

export function PackedView({ path, place, onAgain }: { path: string; place: LumaPlace; onAgain: () => void }): React.JSX.Element {
  const [list, setList] = useState<List | LumaTrouble | null>(null)
  useEffect(() => {
    let gone = false
    void readList(path).then((next) => !gone && setList(next))
    return () => {
      gone = true
    }
  }, [path])
  if (list === null) {
    return <Opening />
  }
  if (typeof list === 'string') {
    return <FileTrouble path={path} place={place} kind={list} onAgain={onAgain} />
  }
  const files = list.entries.filter(({ folder }) => !folder)
  const cut = list.count > list.entries.length
  if (files.length === 0) {
    return <p className="lm-view-note">压缩包为空。</p>
  }
  return (
    <div className="lm-packed">
      <p className="lm-view-foot">
        {`${cut ? `共 ${list.count} 项，仅显示前 ${files.length} 个` : `${files.length} 个文件，解压后共 ${sizeWords(files.reduce((sum, { size }) => sum + size, 0))}`}。仅显示文件列表，未解压。`}
        {files.some(({ locked }) => locked) ? '包含加密文件。' : ''}
      </p>
      <ul>
        {files.map(({ name, size, at, locked }, one) => {
          const shown = plainName(name)
          const end = shown.lastIndexOf('/')
          return (
            <li key={one}>
              <LumaFileIcon path={shown} />
              <span>
                <b>{shown.slice(end + 1)}</b>
                {end > 0 ? <small>{shown.slice(0, end)}</small> : null}
              </span>
              {locked ? <LumaIcon name="lock" /> : null}
              <em>{at?.slice(0, 10)}</em>
              <em>{sizeWords(size)}</em>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
