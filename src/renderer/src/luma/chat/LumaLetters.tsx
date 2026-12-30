// 两个 Bot 之间说的话，点开才看。短的就在这里；长的、有代码的去右边看，不把聊天撑开。
import { markdownPlainText } from '../../../../shared/markdown/markdown-plain-text'
import { showInArea } from '../open/open-area'
import { useLumaPlace } from '../open/place-context'

export type LumaLetter = { /** `运维问` */ who: string; text: string }

const CHARS = 180
const LINES = 5
/** How much of a long one stays in the chat. */
const GLANCE = 90

export const isLongLetter = (text: string): boolean =>
  text.length > CHARS || text.split('\n').length > LINES || /```|^\s*\|.*\|/m.test(text)

function short(text: string): string {
  const plain = markdownPlainText(text.replace(/```[\s\S]*?(?:```|$)/g, '（代码）')) || text
  const lines = plain.split('\n').filter((line) => line.trim()).slice(0, 3).join('\n')
  return lines.length > GLANCE ? `${lines.slice(0, GLANCE)}…` : lines.length < plain.trim().length ? `${lines}…` : lines
}

export function LumaLetters({
  id,
  title,
  letters
}: {
  id: string
  title: string
  letters: readonly LumaLetter[]
}): React.JSX.Element {
  const place = useLumaPlace()
  return (
    <div className="lm-letters">
      {letters.map(({ who, text }) => (
        <p key={who}>
          <b>{who}</b>
          {isLongLetter(text) ? short(text) : text}
        </p>
      ))}
      {letters.some(({ text }) => isLongLetter(text)) ? (
        <button
          type="button"
          onClick={() => showInArea(place.home, { kind: 'letters', key: `letters:${id}`, title, letters })}
        >
          在右侧查看全部
        </button>
      ) : null}
    </div>
  )
}
