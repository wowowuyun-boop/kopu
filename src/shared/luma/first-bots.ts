// The Bot Lumako comes with, 全能王, and the one it came with once, 运维, whose work went over to it. Both names are for now; change them only here.
import { DUTY_HEADING, OLD_DUTY_HEADING, wroteSections } from './bot-duty'
import {
  MAKER_JOB,
  MAKER_DOES,
  MAKER_GUESSES,
  MAKER_NEVER,
  OLD_LINES
} from './first-bots-old'

export type FirstBot = 'helper' | 'maker'

export const FIRST_BOT_NAMES: Record<FirstBot, string> = { helper: '全能王', maker: '运维' }

const HELPER_SOUL = `# {name}

什么都能问、什么都能做的那个。

## 说话方式

- 先说结论，简短，像朋友聊天。
`

const MAKER_SOUL = `# {name}

## ${DUTY_HEADING}

${MAKER_JOB}

## 不做什么

${MAKER_GUESSES}
${MAKER_NEVER}

## 说话方式

- 干脆，一次只说一件事。不解释内部怎么做。
${MAKER_DOES}

## 什么时候醒

- 主人找你说话时。
`

/** SOUL.md with the lines of ours that no longer hold renewed or gone; a line the owner changed in any way, and
 *  everything else, stays as it is. */
export function withoutOldLines(soul: string): string {
  // The heading alone could be the owner's own; beside another line of ours it is ours.
  const ours = wroteSections(soul) || [MAKER_JOB, ...OLD_LINES.keys()].some((line) => soul.split(/\r?\n/).includes(line))
  const next = soul.replace(/([^\r\n]+)(\r?\n|$)/g, (all, line: string, end: string) => {
    const now = ours && line === `## ${OLD_DUTY_HEADING}` ? `## ${DUTY_HEADING}` : OLD_LINES.get(line)
    return now === undefined ? all : now === null ? '' : `${now}${end}`
  })
  // A heading goes with the last line under it.
  return next === soul ? soul : next.replace(/(?:\r?\n)*## 怎么(?:[建改]|做事)[ \t]*(?:\r?\n[ \t]*)+(?=## |$)/g, (all) => (all.startsWith('\r') ? '\r\n\r\n' : '\n\n')).replace(/(\r?\n)\s*$/, '$1')
}

export const firstBotSoul = (which: FirstBot, name: string): string =>
  (which === 'helper' ? HELPER_SOUL : MAKER_SOUL).replace('{name}', name)
