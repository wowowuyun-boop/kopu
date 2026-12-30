import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'

/** What a Bot has learned, and asking the owner about a new one. */
export const LUMA_BOOK_SPECS: CommandSpec[] = [
  {
    path: ['luma', 'skill', 'learn'],
    hidden: true,
    summary: '记下一个做顺了的办法',
    usage: "orca luma skill learn --name <名字> --when <什么时候用> --steps '<步骤；步骤；步骤>' [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'name', 'when', 'steps']
  },
  {
    path: ['luma', 'bot', 'offer'],
    hidden: true,
    summary: '拿一张卡，问主人要不要把一类事算进你的分工',
    usage: 'orca luma bot offer --kind <哪类事> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'why', 'kind', 'self', 'asked', 'bot']
  }
]
