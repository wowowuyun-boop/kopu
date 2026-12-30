import { useState } from 'react'
import { LumaIcon } from '../icons'
import { showLumaPictures } from '../state/pictures'
import { putInBox } from './composer-box'
import { openFolderOf, type LumaPlace } from './open-actions'
import { usePicture } from './read-file'

export function AlbumView({
  place,
  paths
}: {
  place: LumaPlace
  paths: readonly string[]
}): React.JSX.Element {
  const [picked, setPicked] = useState<readonly string[]>([])
  const [busy, setBusy] = useState(false)
  const flip = (path: string): void =>
    setPicked((now) => (now.includes(path) ? now.filter((one) => one !== path) : [...now, path]))
  return (
    <div className="lm-album">
      <div className="lm-album-grid">
        {paths.map((path, at) => (
          <Thumb
            key={path}
            path={path}
            number={at + 1}
            on={picked.includes(path)}
            onOpen={() => showLumaPictures(place, paths, at)}
            onFlip={() => flip(path)}
          />
        ))}
      </div>
      <div className="lm-album-bar">
        <span>{picked.length > 0 ? `已选择 ${picked.length} 张` : `共 ${paths.length} 张`}</span>
        <button
          type="button"
          className="lm-pill"
          onClick={() => setPicked(picked.length === paths.length ? [] : paths)}
        >
          {picked.length === paths.length ? '取消全选' : '全选'}
        </button>
        <button
          type="button"
          className="lm-pill"
          onClick={() => void openFolderOf(picked[0] ?? paths[0]!, place.hostId)}
        >
          打开文件夹
        </button>
        <button
          type="button"
          className="lm-pill"
          data-yes=""
          disabled={picked.length === 0 || busy}
          onClick={() => {
            setBusy(true)
            void putInBox(place.home, picked).then((ok) => {
              setBusy(false)
              if (ok) {
                setPicked([])
              }
            })
          }}
        >
          {busy ? '正在添加…' : '添加到输入框'}
        </button>
      </div>
    </div>
  )
}

function Thumb({
  path,
  number,
  on,
  onOpen,
  onFlip
}: {
  path: string
  number: number
  on: boolean
  onOpen: () => void
  onFlip: () => void
}): React.JSX.Element {
  const src = usePicture(path, true)
  return (
    <div className="lm-thumb" data-on={on ? '' : undefined}>
      <button type="button" aria-label={`查看第 ${number} 张`} disabled={src === false} onClick={onOpen}>
        {src ? <img src={src} alt="" loading="lazy" /> : src === false ? '未找到' : null}
      </button>
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        aria-label={`选择第 ${number} 张`}
        onClick={onFlip}
      >
        <LumaIcon name="check" />
      </button>
    </div>
  )
}
