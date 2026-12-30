import { use, useEffect, useMemo, useState } from 'react'
import { lumaFileKind, LumaFileIcon, LumaIcon, type LumaFileKind } from '../icons'
import { lumaFileLook, lumaFileRuns, lumaPreview } from '../open/file-kinds'
import { useFileMenu } from '../open/file-menu'
import { fileThere, openFolderOf, openLumaFile } from '../open/open-actions'
import { useLumaPlace } from '../open/place-context'
import { findLumaFiles, lumaPrograms } from '../backend/luma-calls'
import { lumaError } from '../bots/bot-actions'
import { AssetThumb } from '../pages/AssetThumb'
import { rememberFiles, wasSeen } from '../state/seen-files'
import type { LumaMadeFile } from '../../../../shared/luma/views'
import { LumaMenuButton } from '../shell/LumaMenu'
import { LumaPictures } from './LumaPictures'
import { LumaNewestContext, LumaRowContext } from './newest-files'

const KIND_WORDS: Record<LumaFileKind, string> = {
  table: '表格',
  pdf: 'PDF',
  text: '文档',
  image: '图片',
  other: '文件'
}
const APART = 3

/** The name with its extension kept in sight when the middle has to go. */
export function FileName({ name }: { name: string }): React.JSX.Element {
  const dot = name.lastIndexOf('.')
  const at = dot > 0 ? Math.max(0, dot - 2) : name.length
  return (
    <>
      <span>{name.slice(0, at)}</span>
      <span>{name.slice(at)}</span>
    </>
  )
}

const isAbsolute = (path: string): boolean => /^(?:[A-Za-z]:[\\/]|[\\/]{1,2})/.test(path)

export function lumaFilePath(path: string, folder: string | null): string | null {
  const clean = path.replace(/^file:\/\/\/?/i, '')
  const full = isAbsolute(clean)
    ? clean
    : folder
      ? `${folder.replace(/[\\/]+$/, '')}/${clean.replace(/^\.[\\/]/, '')}`
      : null
  // One spelling per file, or the same one would show twice.
  return full && /^(?:[A-Za-z]:|\\\\)/.test(full) ? full.replaceAll('/', '\\') : full
}

type Seen = { path: string; there: boolean }

/** A file the Bot named without saying where, found by its name where Bots put their work. */
async function withPlaces(files: readonly Seen[], botId: string | undefined): Promise<Seen[]> {
  const lost = files.filter(({ there }) => !there)
  if (!botId || lost.length === 0) {
    return [...files]
  }
  const nameOf = (path: string): string => path.split(/[\\/]/).pop() ?? path
  const places = await findLumaFiles(botId, lost.map(({ path }) => nameOf(path)).slice(0, 20)).catch(() => ({}) as Record<string, string>)
  const had = new Set(files.flatMap(({ path, there }) => (there ? [path.toLowerCase()] : [])))
  return files.flatMap((file) => {
    const place = file.there ? undefined : places[nameOf(file.path)]
    if (!place) {
      return [file]
    }
    const again = had.has(place.toLowerCase())
    had.add(place.toLowerCase())
    return again ? [] : [{ path: place, there: true }]
  })
}

/** What a reply handed over: pictures as one group, files as cards. A name nobody ever wrote is dropped;
 *  one known to have been written says so when it is gone. */
export function LumaResultFiles({
  paths,
  sure,
  folder,
  except
}: {
  paths: readonly string[]
  /** Files that were really written, by their paths as given. */
  sure: readonly string[]
  folder: string | null
  /** Pictures the reply already shows in place. */
  except: readonly string[]
}): React.JSX.Element | null {
  const { botId } = useLumaPlace()
  const key = JSON.stringify([paths, sure, except])
  const [seen, setSeen] = useState<readonly Seen[]>([])
  useEffect(() => {
    let gone = false
    const [given, written, shown] = JSON.parse(key) as [string[], string[], string[]]
    const full = (list: string[]): string[] =>
      list.flatMap((path) => lumaFilePath(path, folder) ?? [])
    const known = new Set(full(written).map((path) => path.toLowerCase()))
    const already = new Set(full(shown).map((path) => path.toLowerCase()))
    const look = (): void => {
      void Promise.all(
        [...new Set(full(given))]
          .filter((path) => !already.has(path.toLowerCase()))
          .map(async (path) => ({ path, there: await fileThere(path) }))
      )
        .then((found) => withPlaces(found, botId))
        .then((found) => {
          if (!gone) {
            rememberFiles(found.flatMap(({ path, there }) => (there ? [path] : [])))
            setSeen(
              found.filter(
                ({ path, there }) => there || known.has(path.toLowerCase()) || wasSeen(path)
              )
            )
          }
        })
    }
    look()
    window.addEventListener('focus', look)
    return () => {
      gone = true
      window.removeEventListener('focus', look)
    }
  }, [key, folder, botId])
  const pictures = useMemo(
    () => seen.filter(({ path, there }) => there && lumaFileKind(path) === 'image'),
    [seen]
  )
  const files = seen.filter((entry) => !pictures.includes(entry))
  const row = use(LumaRowContext)
  const newest = use(LumaNewestContext)
  const tell = newest?.tell
  useEffect(() => tell?.(row, seen.map(({ path }) => path)), [tell, row, seen])
  return (
    <>
      {pictures.length > 0 ? <LumaPictures paths={pictures.map(({ path }) => path)} /> : null}
      {files.length > APART ? (
        <FileGroup files={files} />
      ) : (
        files.map((entry) => {
          const old = newest?.isOld(row, entry.path) === true
          return <FileCard key={entry.path} {...entry} line={old} old={old} />
        })
      )}
    </>
  )
}

/** Whether this Bot made the program and it is still as it left it; asked again when the window comes back. */
function useMade(path: string, runs: boolean): boolean {
  const { botId } = useLumaPlace()
  const [mine, setMine] = useState(false)
  useEffect(() => {
    if (!runs || !botId) {
      setMine(false)
      return
    }
    let gone = false
    const look = (): void => {
      void lumaPrograms.check(botId, path).then(
        (can) => !gone && setMine(can),
        () => !gone && setMine(false)
      )
    }
    look()
    window.addEventListener('focus', look)
    return () => {
      gone = true
      window.removeEventListener('focus', look)
    }
  }, [path, runs, botId])
  return mine
}

/** What the owner attached to a message: pictures as pictures, the rest by name. */
export function LumaSentFiles({ paths }: { paths: readonly string[] }): React.JSX.Element {
  const pictures = paths.filter((path) => lumaFileKind(path) === 'image')
  const files = paths.filter((path) => !pictures.includes(path))
  return (
    <>
      {pictures.length > 0 ? <LumaPictures paths={pictures} mine /> : null}
      {files.length > 0 ? (
        <div className="lm-files">
          {files.map((path) => (
            <FileCard key={path} path={path} there line />
          ))}
        </div>
      ) : null}
    </>
  )
}

function FileCard({
  path,
  there,
  line = false,
  old = false
}: Seen & {
  line?: boolean
  /** Handed over again further down, where its card is. */
  old?: boolean
}): React.JSX.Element {
  const place = useLumaPlace()
  const [missed, setMissed] = useState(false)
  useEffect(() => setMissed(false), [there])
  const gone = !there || missed
  const menu = useFileMenu(gone ? undefined : path, place)
  // A script nobody would double-click is read, not run.
  const runs = lumaFileRuns(path) && lumaPreview(path) === null
  const mine = useMade(path, there && runs)
  const [starting, setStarting] = useState(false)
  const name = path.split(/[\\/]/).pop() ?? path
  const look = useMemo(
    (): LumaMadeFile | null =>
      line || gone || !lumaFileLook(path)
        ? null
        : { id: path, name, kind: 'document', path, size: null, exists: true, at: 0, botId: place.botId ?? null, sessionId: null },
    [line, gone, path, name, place.botId]
  )
  const open = async (): Promise<void> => {
    if (!(await fileThere(path))) {
      setMissed(true)
    } else if (runs && mine && place.botId) {
      setStarting(true)
      await lumaPrograms.open(place.botId, path).catch(lumaError)
      window.setTimeout(() => setStarting(false), 2_000)
    } else if (runs) {
      await openFolderOf(path, place.hostId)
    } else {
      openLumaFile(place, path)
    }
  }
  return (
    <div className={line ? 'lm-file-line' : 'lm-file'} data-gone={gone ? '' : undefined} data-old={old ? '' : undefined}>
      {look ? (
        // The same press as the row below, which says it in words.
        <button type="button" className="lm-file-look" tabIndex={-1} aria-hidden title={path} onClick={() => void open()}>
          <AssetThumb file={look} chat />
        </button>
      ) : null}
      <button type="button" className="lm-file-main" disabled={gone || starting} title={path} onClick={() => void open()}>
        <LumaFileIcon path={path} />
        <span>
          <b>
            <FileName name={name} />
          </b>
          {line && !gone ? (
            old ? <small>文件已更新，请查看下方最新版本</small> : null
          ) : (
            <small>
              {gone
                ? '未找到文件，请检查是否已移动或删除'
                : runs
                  ? mine
                    ? 'Bot 生成的程序，点击后才会运行'
                    : '请在文件夹中确认后运行程序'
                  : KIND_WORDS[lumaFileKind(path)]}
            </small>
          )}
        </span>
        {gone ? null : <em>{starting ? '正在打开' : runs && !mine ? '打开所在文件夹' : '打开'}</em>}
      </button>
      {gone || (runs && !mine) ? null : <LumaMenuButton label={`${name}：更多`} items={menu} />}
    </div>
  )
}

function FileGroup({ files }: { files: readonly Seen[] }): React.JSX.Element {
  const [all, setAll] = useState(false)
  const place = useLumaPlace()
  const shown = all ? files : files.slice(0, APART)
  const first = files.find(({ there }) => there)
  return (
    <div className="lm-files" role="group" aria-label={`${files.length} 个文件`}>
      <header>
        <b>{files.length} 个文件</b>
        {first ? (
          <button type="button" onClick={() => void openFolderOf(first.path, place.hostId)}>
            打开文件夹
          </button>
        ) : null}
      </header>
      {shown.map((entry) => (
        <FileCard key={entry.path} {...entry} line />
      ))}
      <button
        type="button"
        className="lm-more"
        aria-expanded={all}
        onClick={() => setAll(!all)}
      >
        {all ? '收起' : `另有 ${files.length - APART} 个`}
        <LumaIcon name="down" />
      </button>
    </div>
  )
}
