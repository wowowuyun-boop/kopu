// 聊天里居中的小字，有几种不只是一句话：「学会了…」能撤销，「建好了…」和「是否连接…」是一张卡。
import type { Bot } from '../../../../shared/bot-types'
import type { LumaSkill } from '../../../../shared/luma/book'
import { changeBook, useBook } from '../backend/book-calls'
import { lumaError } from '../bots/bot-actions'
import { openPanelPage } from '../state/panel-page'
import { LumaConnectCard } from './LumaConnectCard'
import { LumaMadeCard } from './LumaMadeCard'
import '../bots/book.css'

/** The backend's id for such a line (`freshId`, always ten signs), wherever the chat's record keeps it in its own. */
const MARK = /luma-note(?::|%3A)(skill|made|connect)-([0-9a-f]{10})/i
export const isLumaMark = (key: string): boolean => MARK.test(key)

export function LumaNoteLine({ id, text, bot, fresh }: { id: string; text: string; bot: Bot | null; fresh: boolean }): React.JSX.Element {
  const [, kind, ref = ''] = MARK.exec(id) ?? []
  if (kind === 'skill' && bot) {
    return <Learned bot={bot} skillId={ref} text={text} fresh={fresh} />
  }
  if (kind === 'connect') {
    return <LumaConnectCard cardId={ref} text={text} />
  }
  return kind === 'made' ? <LumaMadeCard madeId={ref} text={text} fresh={fresh} /> : <p className="lm-when">{text}</p>
}

const GONE: Record<NonNullable<LumaSkill['gone']>, string> = { undone: '已撤销', deleted: '已删除' }

function Learned({ bot, skillId, text, fresh }: { bot: Bot; skillId: string; text: string; fresh: boolean }): React.JSX.Element {
  // Each new one is read anew: the page may be open beside it.
  const book = useBook(bot.id, skillId)
  const skill = book && book !== 'failed' ? book.skills.find(({ id }) => id === skillId) : undefined
  if (!skill) {
    return <p className="lm-when">{text}</p>
  }
  const change = (how: 'undone' | null): void =>
    void changeBook(how ? { do: 'skill-drop', botId: bot.id, id: skillId, how } : { do: 'skill-back', botId: bot.id, id: skillId }).catch(lumaError)
  return (
    <p className="lm-when lm-learned" role="status" data-fresh={fresh ? '' : undefined}>
      {skill.gone ? (
        <span>
          {GONE[skill.gone]}「{skill.name}」
        </span>
      ) : (
        <button type="button" onClick={() => openPanelPage(bot.id, 'skills', skillId)}>
          已添加技能「{skill.name}」
        </button>
      )}
      <button type="button" data-undo="" onClick={() => change(skill.gone ? null : 'undone')}>
        {skill.gone ? '恢复' : '撤销'}
      </button>
    </p>
  )
}
