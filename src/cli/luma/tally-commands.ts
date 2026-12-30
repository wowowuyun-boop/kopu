// `orca luma tally`: a Bot passes on what the owner wants kept count of, and asks what it comes to. Lumako does the sums.
import { TALLY_BY, TALLY_HOWS, type LumaTallyLook, type LumaTallyWrite, type TallyHow } from '../../shared/luma/tally/tally-contract'
import { callerChat } from '../automations/automation-caller-chat'
import { getOptionalStringFlag, getPresentNonBlankRepeatedStringFlag, getRequiredStringFlag } from '../arguments/flags'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'

type Flags = Parameters<CommandHandler>[0]['flags']
const wrong = (words: string): never => {
  throw new RuntimeClientError('invalid_argument', words)
}
const chat = (): { callerSessionId: string } => {
  const { callerSessionId } = callerChat()
  return callerSessionId ? { callerSessionId } : wrong('这个命令只在 Kopu 的聊天里用。')
}
/** The flags that were given, under the names the backend has for them. */
const given = (flags: Flags, names: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(names).flatMap(([flag, name]) => {
      const text = getOptionalStringFlag(flags, flag)
      return text === undefined ? [] : [[name, text]]
    })
  )
const oneOf = <T extends string>(flags: Flags, flag: string, allowed: readonly T[]): T | undefined => {
  const text = getOptionalStringFlag(flags, flag)
  return text === undefined ? undefined : (allowed.find((one) => one === text) ?? wrong(`--${flag} 只能是 ${allowed.join('、')}。`))
}

/** 「打印;28;办公;昨天」 of `--item`, or 「acme;客户;今天」 of `--word`. */
export function itemOf(text: string, numbers: boolean): { name: string; num?: string; kind?: string; day?: string } {
  const cells = text.split(/[;；]/).map((cell) => cell.trim())
  const most = numbers ? 4 : 3
  if (cells.length > most) {
    wrong(`「${text}」多了几格。${numbers ? '一笔是：叫什么;数;哪类;哪天' : '一样是：叫什么;哪类;哪天'}，名字里不要用分号。`)
  }
  const [name = '', ...rest] = cells
  const [num, kind, day] = numbers ? rest : [undefined, ...rest]
  return { name, ...(num ? { num } : {}), ...(kind ? { kind } : {}), ...(day ? { day } : {}) }
}

const SHORT = '这些数是给你看的，主人没问就不用报。'
const write = async ({ client, json }: Parameters<CommandHandler>[0], step: LumaTallyWrite): Promise<void> => {
  printResult(await client.call<{ lines: string[] }>('luma.tally.write', step), json, ({ lines }) => [...lines, SHORT].join('\n'))
}
const ids = (flags: Flags): string[] => getRequiredStringFlag(flags, 'id').split(/[,，\s]+/).filter(Boolean)
const back =
  (how: 'undo' | 'back'): CommandHandler =>
  (args) =>
    write(args, { do: how === 'undo' && args.flags.get('change') === true ? 'unchange' : how, ...chat(), ids: ids(args.flags) })
const look =
  (show: LumaTallyLook['show']): CommandHandler =>
  async ({ client, flags, json }) => {
    const by = oneOf(flags, 'by', TALLY_BY)
    const question: LumaTallyLook = { ...chat(), show, ...given(flags, { bot: 'bot', in: 'matter', when: 'when', kind: 'kind', find: 'find' }), ...(by ? { by } : {}) }
    printResult(await client.call<{ lines: string[] }>('luma.tally.look', question), json, ({ lines }) => lines.join('\n'))
  }

export const LUMA_TALLY_HANDLERS: Record<string, CommandHandler> = {
  'luma tally add': (args) => {
    const { flags } = args
    const how: TallyHow | undefined = oneOf(flags, 'as', TALLY_HOWS)
    const fresh = flags.get('new') === true
    if (fresh !== (how !== undefined)) {
      wrong(fresh ? '第一次记，写明 --as sum（加起来）、latest（看最近一次）、count（数个数）或 tick（打勾）。' : '--as 只在第一次、和 --new 一起写。')
    }
    const nums = getPresentNonBlankRepeatedStringFlag(flags, 'item') ?? []
    const plain = getPresentNonBlankRepeatedStringFlag(flags, 'word') ?? []
    if ((nums.length === 0) === (plain.length === 0)) {
      wrong("写明记什么。有数的用 --item '打印;28;办公'，没有数的（线索、待办）用 --word '交周报'，两种不混着写。")
    }
    return write(args, {
      do: 'add',
      ...chat(),
      matter: getRequiredStringFlag(flags, 'in'),
      items: [...nums.map((text) => itemOf(text, true)), ...plain.map((text) => itemOf(text, false))],
      ...(how ? { fresh: { how, ...(flags.get('apart') === true ? { apart: true } : {}) } } : {}),
      ...given(flags, { unit: 'unit', from: 'from' }),
      ...(flags.get('again') === true ? { again: true } : {})
    })
  },
  'luma tally change': (args) => {
    const { flags } = args
    if (flags.get('done') === true && flags.get('open') === true) {
      wrong('--done 和 --open 只能写一个。')
    }
    const done = flags.get('done') === true ? true : flags.get('open') === true ? false : undefined
    return write(args, {
      do: 'change',
      ...chat(),
      id: getRequiredStringFlag(flags, 'id'),
      ...given(flags, { name: 'name', num: 'num', kind: 'kind', day: 'day', from: 'from' }),
      ...(done === undefined ? {} : { done })
    })
  },
  'luma tally undo': back('undo'),
  'luma tally back': back('back'),
  'luma tally set': (args) => {
    const { flags } = args
    const how = oneOf(flags, 'as', TALLY_HOWS)
    const per = oneOf(flags, 'per', ['day', 'week', 'month'] as const)
    return write(args, {
      do: 'set',
      ...chat(),
      matter: getRequiredStringFlag(flags, 'in'),
      ...given(flags, { name: 'name', unit: 'unit', limit: 'limit', from: 'from' }),
      ...(how ? { how } : {}),
      ...(per ? { per } : {})
    })
  },
  'luma tally sum': look('sum'),
  'luma tally list': look('list')
}
