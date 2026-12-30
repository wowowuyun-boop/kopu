import type { Bot } from '../../../../shared/bot-types'
import { LumaIcon } from '../icons'
import { LumaMenuButton } from '../shell/LumaMenu'
import { LEVEL_WORDS } from './level-words'
import './place.css'
import { useLumaPlace } from './use-place'

/** 输入框下面的一小行：在哪个文件夹里做，做到哪一步要问。 */
export function PlaceLine({ bot }: { bot: Bot }): React.JSX.Element | null {
  const { place, folderItems, levelItems } = useLumaPlace(bot.id, bot.name)
  if (!place) {
    return <div className="lm-place" aria-hidden />
  }
  const gone = place.state === 'gone'
  return (
    <div className="lm-place">
      <LumaMenuButton
        label={gone ? '无法打开工作区，请重新选择' : `工作区：${place.path ?? ''}`}
        items={folderItems}
        align="start"
        className="lm-place-button"
      >
        <LumaIcon name="folder" />
        <span data-gone={gone ? '' : undefined}>
          {gone ? `「${place.name}」无法打开，请重新选择` : place.name}
        </span>
        {place.waiting ? <small>当前任务完成后切换</small> : null}
      </LumaMenuButton>
      <span className="lm-place-gap" />
      <LumaMenuButton
        label={`权限：${LEVEL_WORDS[place.level][0]}`}
        items={levelItems}
        className="lm-place-button"
      >
        <LumaIcon name="shield" />
        <span>{LEVEL_WORDS[place.level][0]}</span>
      </LumaMenuButton>
    </div>
  )
}
