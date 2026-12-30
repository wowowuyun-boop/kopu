import { LumaFileIcon } from '../../icons'
import { openFolderOf, openWithOther, type LumaPlace } from '../open-actions'
import { TROUBLE_WORDS, type LumaTrouble } from './trouble-words'

/** Why a file is not shown, and what can be done about it. Nothing outside opens before a press. */
export function FileTrouble({
  path,
  place,
  kind,
  onAgain
}: {
  path: string
  place: LumaPlace
  kind: LumaTrouble
  onAgain?: () => void
}): React.JSX.Element {
  const { title, words, offers } = TROUBLE_WORDS[kind]
  const does = {
    again: { words: '重试', press: onAgain },
    folder: { words: '打开所在文件夹', press: () => void openFolderOf(path, place.hostId) },
    other: { words: '使用其他程序打开', press: () => void openWithOther(path) }
  }
  return (
    <div className="lm-blank" role="status">
      <LumaFileIcon path={path} />
      <h2>{title}</h2>
      <p>{words}</p>
      <div className="lm-two">
        {offers.map((offer, at) =>
          does[offer].press ? (
            <button key={offer} type="button" className="lm-big" data-yes={at === 0 ? '' : undefined} onClick={does[offer].press}>
              {does[offer].words}
            </button>
          ) : null
        )}
      </div>
    </div>
  )
}

export const Opening = (): React.JSX.Element => (
  <p className="lm-view-note" role="status">
    正在打开…
  </p>
)
