import type { LumaLevel } from '../../../../shared/luma/workspace'
import { MODE_WORDS } from '../bots/mode-words'

export const LEVEL_WORDS: Record<LumaLevel, readonly [string, string]> = {
  ask: MODE_WORDS.ask,
  work: [
    '工作区内免确认',
    '工作区内的常规操作直接执行。修改工作区外的文件、删除、对外发送、付费和修改系统前需确认。'
  ],
  all: MODE_WORDS['full-access']
}
