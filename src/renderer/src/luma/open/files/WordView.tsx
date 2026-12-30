import { createElement } from 'react'
import type { WordBlock, WordPicture, WordRun, WordText } from '../../../../../shared/luma/files/word'
import { usePictures } from './use-office-file'

type Urls = Record<string, string>

function Run({ run, urls }: { run: WordRun | WordPicture; urls: Urls }): React.JSX.Element | null {
  if ('picture' in run) {
    return urls[run.picture] ? <img src={urls[run.picture]} alt="" draggable={false} style={{ width: run.width || undefined }} /> : null
  }
  const { text, bold, italic, underline, strike, marked, color, raised } = run
  const line = [underline ? 'underline' : '', strike ? 'line-through' : ''].filter(Boolean).join(' ')
  const style = { ...(color ? { '--lm-own': color } : {}), ...(italic ? { fontStyle: 'italic' } : {}), ...(line ? { textDecoration: line } : {}) }
  const words = (
    <span data-marked={marked ? '' : undefined} data-own={color ? '' : undefined} style={Object.keys(style).length > 0 ? style : undefined}>
      {text}
    </span>
  )
  const strong = bold ? <strong>{words}</strong> : words
  return raised === 'up' ? <sup>{strong}</sup> : raised === 'down' ? <sub>{strong}</sub> : strong
}

function Block({ block, urls }: { block: WordBlock; urls: Urls }): React.JSX.Element {
  if (block.is === 'table') {
    return (
      <div className="lm-word-table">
        <table>
          <tbody>
            {block.rows.map(({ cells }, at) => (
              <tr key={at}>
                {cells.map(({ blocks, span, down, fill }, column) => (
                  <td key={column} colSpan={span} rowSpan={down} data-fill={fill ? '' : undefined} style={fill ? { background: fill } : undefined}>
                    {blocks.map((inner, one) => (
                      <Block key={one} block={inner} urls={urls} />
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  const { heading, side, list, runs } = block
  const words = runs.map((run, at) => <Run key={at} run={run} urls={urls} />)
  return createElement(
    heading === undefined ? 'p' : `h${Math.max(1, heading)}`,
    { 'data-side': side, 'data-title': heading === 0 ? '' : undefined, 'data-list': list ? '' : undefined, style: list ? { paddingLeft: 28 + list.depth * 24 } : undefined },
    list ? <i>{list.mark}</i> : null,
    ...words
  )
}

export function WordView({ word }: { word: WordText }): React.JSX.Element {
  const urls = usePictures(word.pictures)
  const empty = word.blocks.every((block) => block.is === 'text' && block.runs.length === 0)
  return empty ? (
    <p className="lm-view-note">文档无文本内容。</p>
  ) : (
    <div className="lm-view-page lm-word">
      {word.blocks.map((block, at) => (
        <Block key={at} block={block} urls={urls} />
      ))}
      {word.cut ? <p className="lm-view-foot">内容过长，仅显示部分内容。</p> : null}
    </div>
  )
}
