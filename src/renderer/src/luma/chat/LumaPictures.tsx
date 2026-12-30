import { openFolderOf, openLumaAlbum, saveLumaCopy } from '../open/open-actions'
import { useLumaPlace } from '../open/place-context'
import { usePicture } from '../open/read-file'
import { LumaContextMenu } from '../shell/LumaMenu'
import { showLumaPictures } from '../state/pictures'

const SHOWN = 5
const onDisk = (path: string): boolean => !/^(?:https?|data|blob):/i.test(path)

/** Pictures given together are one group: large when alone, side by side in pairs, a small wall beyond. */
export function LumaPictures({
  paths,
  mine = false
}: {
  paths: readonly string[]
  /** The owner's own, on their side of the chat. */
  mine?: boolean
}): React.JSX.Element {
  const place = useLumaPlace()
  const shown = paths.slice(0, SHOWN)
  const rest = paths.length - shown.length
  const local = paths.find(onDisk)
  return (
    <div className="lm-shots" data-mine={mine ? '' : undefined}>
      <div className="lm-wall" data-count={shown.length}>
        {shown.map((path, at) => (
          <LumaContextMenu
            key={path}
            items={
              onDisk(path)
                ? [
                    { label: '另存为', icon: 'save', onPick: () => void saveLumaCopy(path) },
                    {
                      label: '打开文件夹',
                      icon: 'folder',
                      onPick: () => void openFolderOf(path, place.hostId)
                    }
                  ]
                : [
                    {
                      label: '查看大图',
                      icon: 'images',
                      onPick: () => showLumaPictures(place, paths, at)
                    }
                  ]
            }
          >
            <button
              type="button"
              aria-label={
                rest > 0 && at === SHOWN - 1
                  ? `查看大图，另有 ${rest} 张`
                  : `查看大图，第 ${at + 1} 张，共 ${paths.length} 张`
              }
              onClick={() => showLumaPictures(place, paths, at)}
            >
              <Shot path={path} />
              {rest > 0 && at === SHOWN - 1 ? <span>+{rest}</span> : null}
            </button>
          </LumaContextMenu>
        ))}
      </div>
      {paths.length > 2 ? (
        <div className="lm-shots-more">
          <button
            type="button"
            onClick={() => openLumaAlbum(place, `${paths.length} 张图片`, paths)}
          >
            查看全部
          </button>
          {local ? (
            <button type="button" onClick={() => void openFolderOf(local, place.hostId)}>
              打开文件夹
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function Shot({ path }: { path: string }): React.JSX.Element {
  const src = usePicture(path)
  return src ? (
    <img src={src} alt="" draggable={false} />
  ) : (
    <i>{src === false ? '未找到图片' : ''}</i>
  )
}
