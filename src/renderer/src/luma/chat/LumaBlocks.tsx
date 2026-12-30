// 聊天里的代码和表格：直接放在它的话里，各垫一块底。太长的先露前面一段，能展开，也能在右边打开。
import { isValidElement, useContext, type ReactNode } from 'react'
import { NativeChatCodeBlock } from '@/components/native-chat/markdown/code/NativeChatCodeBlock'
import { getCodeFenceLanguageLabel } from '@/components/native-chat/markdown/code/code-fence-language-label'
import { NativeChatMarkdownCodeBlockContext } from '@/components/native-chat/markdown/native-chat-markdown-code-block-context'
import { useNativeChatDisclosure } from '@/components/native-chat/messages/disclosure/native-chat-disclosure-store'
import { showInArea } from '../open/open-area'
import { useLumaPlace } from '../open/place-context'
import { CODE_MOST, CODE_SHOWN, codeLines, fenced } from './long-blocks'

type BlockProps = React.ComponentProps<typeof NativeChatCodeBlock>

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(textOf).join('')
  }
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : ''
}

/** Code in a reply. The chat's own copy and wrap buttons stay as they are. */
export function LumaCodeBlock(props: BlockProps): React.JSX.Element {
  const { rowKey } = useContext(NativeChatMarkdownCodeBlockContext)
  const code = textOf(props.children)
  const lines = codeLines(code)
  const { language = '', sourceLine } = props
  const id = `${rowKey ?? 'code'}:${sourceLine ?? 0}`
  const title = language ? `${getCodeFenceLanguageLabel(language)} 代码` : '代码'
  return (
    <LumaLong
      id={`code:${id}`}
      long={lines > CODE_MOST}
      count={lines}
      kind="code"
      title={title}
      whole={() => fenced(code, language)}
    >
      <NativeChatCodeBlock {...props} />
    </LumaLong>
  )
}

/** A block that shows its beginning until asked for the rest. */
export function LumaLong({
  id,
  long,
  count,
  kind,
  title,
  whole,
  children
}: {
  id: string
  long: boolean
  count: number
  kind: 'code' | 'table'
  /** What it is called beside the chat. */
  title: string
  /** All of it, as Markdown. */
  whole: () => string
  children: ReactNode
}): React.JSX.Element {
  const { home } = useLumaPlace()
  const { open, setOpen } = useNativeChatDisclosure(`luma-long:${id}`, false)
  const style: React.CSSProperties & Record<'--shown', number> = { '--shown': CODE_SHOWN }
  return (
    <div className="lm-long" data-kind={kind} data-cut={long && !open ? '' : undefined} style={style}>
      {children}
      {long ? (
        // Not the message's words: neither found nor copied with them.
        <div className="lm-long-foot" data-native-chat-find-skip>
          <button type="button" data-unfold="" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? '收起' : `展开全部 ${count} 行`}
          </button>
          <button
            type="button"
            onClick={() =>
              showInArea(home, { kind: 'letters', key: `long:${id}`, title, letters: [{ who: title, text: whole() }] })
            }
          >
            在右侧打开
          </button>
        </div>
      ) : null}
    </div>
  )
}
