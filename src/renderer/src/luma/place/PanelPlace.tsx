import { useId } from 'react'
import type { Bot } from '../../../../shared/bot-types'
import { LumaIcon } from '../icons'
import { LumaMenuButton } from '../shell/LumaMenu'
import { LEVEL_WORDS } from './level-words'
import './place.css'
import { useLumaPlace } from './use-place'

/** 资料栏里的「工作区」和「权限」。 */
export function PanelPlace({ bot }: { bot: Bot }): React.JSX.Element {
  const { place, folderItems, pickLevel } = useLumaPlace(bot.id, bot.name)
  const id = useId()
  return (
    <>
      <div className="lm-bot-card lm-panel-card">
        <LumaMenuButton label="工作区" items={folderItems} className="lm-bot-line">
          <span>工作区</span>
          <em data-gone={place?.state === 'gone' ? '' : undefined} title={place?.path ?? undefined}>
            {!place ? '' : place.state === 'gone' ? '无法打开，请重新选择' : place.name}
          </em>
          <LumaIcon name="right" />
        </LumaMenuButton>
      </div>
      {place?.waiting ? <p className="lm-bot-about">当前任务完成后切换工作区。</p> : null}
      <div className="lm-panel-section">
        <h2 id={id}>权限</h2>
        <div className="lm-bot-modes lm-panel-modes lm-place-modes" role="radiogroup" aria-labelledby={id}>
          {(['ask', 'work', 'all'] as const).map((level) => (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={place?.level === level}
              onClick={() => pickLevel(level)}
            >
              {LEVEL_WORDS[level][0]}
            </button>
          ))}
        </div>
        <p className="lm-bot-about">{place ? LEVEL_WORDS[place.level][1] : ''}</p>
      </div>
    </>
  )
}
