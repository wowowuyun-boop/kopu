import { NativeChatPacedMarkdown } from '@/components/native-chat/markdown/NativeChatPacedMarkdown'
import { NativeChatCodeBlock } from '@/components/native-chat/markdown/code/NativeChatCodeBlock'
import type { LumaLetter } from '../chat/LumaLetters'

/** What two Bots said to each other, whole. */
export function LettersView({ id, letters }: { id: string; letters: readonly LumaLetter[] }): React.JSX.Element {
  return (
    <div className="lm-view">
      <div className="lm-view-page">
        {letters.map(({ who, text }) => (
          <section key={who} className="lm-letter">
            <h2>{who}</h2>
            <NativeChatPacedMarkdown
              rowKey={`${id}:${who}`}
              content={text}
              variant="document"
              className="lm-words"
              renderCodeBlock={NativeChatCodeBlock}
              streaming={false}
            />
          </section>
        ))}
      </div>
    </div>
  )
}
