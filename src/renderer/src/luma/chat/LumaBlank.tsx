import { useEffect, useState } from 'react'
import type { Bot } from '../../../../shared/bot-types'
import { gistOf } from '../../../../shared/luma/bot-duty'
import { readLumaPurpose } from '../bots/bot-actions'
import { EXAMPLES, folderWords, useGreets } from '../welcome/greeting'
import { useLumaPlace } from '../place/use-place'
import { LumaAvatar } from '../bots/LumaAvatar'

/** What the first Bot of a new install says before anything is said to it, once. */
function FirstWords({ bot, onExample }: { bot: Bot; onExample: (words: string) => void }): React.JSX.Element {
  const { place } = useLumaPlace(bot.id, bot.name)
  return (
    <div className="lm-blank gap-2 overflow-auto" style={{ scrollbarWidth: 'none' }}>
      <LumaAvatar bot={bot} size={96} follow />
      <h2 className="break-words">我是 {bot.name}。请输入任务要求。</h2>
      {place?.path ? <p>生成的文件保存在「{folderWords(place.path)}」中。</p> : null}
      {EXAMPLES.map((example) => (
        <button className="lm-pill" type="button" key={example} onClick={() => onExample(example)}>
          {example}
        </button>
      ))}
    </div>
  )
}

/** A chat with nothing in it yet, one still opening, or one that would not open. */
export function LumaBlank({
  bot,
  state,
  onRetry,
  onExample
}: {
  bot: Bot
  state: 'empty' | 'loading' | 'error'
  onRetry?: () => void
  onExample?: (words: string) => void
}): React.JSX.Element {
  const [purpose, setPurpose] = useState('')
  const says = useGreets(bot.id)
  useEffect(() => {
    let gone = false
    void readLumaPurpose(bot)
      .then((text) => !gone && setPurpose(text))
      .catch(() => {})
    return () => {
      gone = true
    }
  }, [bot])
  if (state === 'empty' && onExample && says) {
    return <FirstWords bot={bot} onExample={onExample} />
  }
  return (
    <div className="lm-blank" role={state === 'empty' ? undefined : 'status'}>
      <LumaAvatar bot={bot} size={112} />
      <h2 className="break-words">
        {state === 'error' ? '对话加载失败' : state === 'empty' ? `我是 ${bot.name}。请输入任务要求。` : bot.name}
      </h2>
      {state === 'loading' ? (
        <p>正在打开…</p>
      ) : state === 'error' ? (
        <>
          <p>连接中断，已有对话已保留。</p>
          {onRetry ? (
            <div className="lm-two">
              <button type="button" className="lm-big" data-yes="" onClick={onRetry}>
                重试
              </button>
            </div>
          ) : null}
        </>
      ) : purpose ? (
        <p>{gistOf(purpose)}</p>
      ) : null}
    </div>
  )
}
