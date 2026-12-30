import { useEffect } from 'react'
import { LumaIcon } from '../icons'
import { openFolderOf, saveLumaCopy } from '../open/open-actions'
import { usePicture } from '../open/read-file'
import { closeLumaPictures, showLumaPictures, type LumaPictures } from '../state/pictures'

export function LumaLightbox({ shown }: { shown: LumaPictures }): React.JSX.Element {
  const { place, paths, at } = shown
  const path = paths[at]!
  const src = usePicture(path)
  const many = paths.length > 1
  useEffect(() => {
    const move = (step: number): void =>
      showLumaPictures(place, paths, (at + step + paths.length) % paths.length)
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeLumaPictures()
      } else if (many && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
        event.preventDefault()
        event.stopPropagation()
        move(event.key === 'ArrowRight' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [place, paths, at, many])
  const onDisk = !/^(?:https?|data|blob):/i.test(path)
  return (
    <div className="lm-big-view" role="dialog" aria-modal="true" aria-label="查看大图">
      <button
        type="button"
        className="lm-big-back"
        aria-label="关闭"
        tabIndex={-1}
        onClick={closeLumaPictures}
      />
      {src ? (
        <img src={src} alt="" />
      ) : (
        <p role="status">{src === false ? '未找到图片' : '正在打开…'}</p>
      )}
      {many ? (
        <>
          <button
            type="button"
            className="lm-round"
            data-side="left"
            aria-label="上一张"
            onClick={() => showLumaPictures(place, paths, (at + paths.length - 1) % paths.length)}
          >
            <LumaIcon name="left" />
          </button>
          <button
            type="button"
            className="lm-round"
            data-side="right"
            aria-label="下一张"
            onClick={() => showLumaPictures(place, paths, (at + 1) % paths.length)}
          >
            <LumaIcon name="forward" />
          </button>
        </>
      ) : null}
      <div className="lm-big-bar">
        {many ? (
          <span>
            {at + 1} / {paths.length}
          </span>
        ) : null}
        {onDisk && src ? (
          <>
            <button type="button" onClick={() => void saveLumaCopy(path)}>
              另存为
            </button>
            <button type="button" onClick={() => void openFolderOf(path, place.hostId)}>
              打开文件夹
            </button>
          </>
        ) : null}
        <button type="button" autoFocus onClick={closeLumaPictures}>
          关闭
        </button>
      </div>
    </div>
  )
}
