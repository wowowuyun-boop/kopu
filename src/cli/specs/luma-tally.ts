import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'
import { TALLY_NOTES } from './luma-guide'

/** Keeping count of something for the owner. */
export const LUMA_TALLY_SPECS: CommandSpec[] = [
  {
    path: ['luma', 'tally', 'add'],
    hidden: true,
    summary: '记一笔或几笔',
    usage:
      "orca luma tally add --in <哪件事> (--item '<叫什么;数;哪类;哪天>'... | --word '<叫什么;哪类;哪天>'...) [--unit <单位>] [--new --as <sum|latest|count|tick> [--apart]] [--from <哪里看来的>] [--again] [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'in', 'item', 'word', 'unit', 'new', 'as', 'apart', 'from', 'again'],
    booleanFlags: ['new', 'apart', 'again'],
    repeatableFlags: ['item', 'word'],
    notes: TALLY_NOTES
  },
  {
    path: ['luma', 'tally', 'change'],
    hidden: true,
    summary: '改一笔，或者打勾',
    usage: 'orca luma tally change <T编号> [--name <叫什么>] [--num <数>] [--kind <哪类>] [--day <哪天>] [--done | --open] [--from <哪里看来的>] [--json]',
    positionalArgs: ['id'],
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'name', 'num', 'kind', 'day', 'done', 'open', 'from'],
    booleanFlags: ['done', 'open']
  },
  {
    path: ['luma', 'tally', 'undo'],
    hidden: true,
    summary: '撤回几笔；加 --change 只撤回上一次改动',
    usage: 'orca luma tally undo <T编号,T编号> [--change] [--json]',
    positionalArgs: ['id'],
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'change'],
    booleanFlags: ['change']
  },
  {
    path: ['luma', 'tally', 'back'],
    hidden: true,
    summary: '恢复撤回过的',
    usage: 'orca luma tally back <T编号,T编号> [--json]',
    positionalArgs: ['id'],
    allowedFlags: [...GLOBAL_FLAGS, 'id']
  },
  {
    path: ['luma', 'tally', 'set'],
    hidden: true,
    summary: '改名字、单位、上限',
    usage: 'orca luma tally set --in <哪件事> [--name <新名字>] [--unit <单位>] [--limit <数|none> --per <day|week|month>] [--as <sum|latest|count|tick>] [--from <哪里看来的>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'in', 'name', 'unit', 'limit', 'per', 'as', 'from']
  },
  {
    path: ['luma', 'tally', 'sum'],
    hidden: true,
    summary: '问合计，软件来算',
    usage: "orca luma tally sum [--in <哪件事>] [--when '<这个月|上周|2026-12|…>'] [--by <day|week|month|kind>] [--kind <哪类>] [--find <名字里的字>] [--bot <别的 Bot>] [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'in', 'when', 'by', 'kind', 'find', 'bot']
  },
  {
    path: ['luma', 'tally', 'list'],
    hidden: true,
    summary: '看记了哪些事；写明哪件，就列出每一笔和编号',
    usage: "orca luma tally list [--in <哪件事>] [--when '<这个月|上周|2026-12|…>'] [--by <day|week|month|kind>] [--kind <哪类>] [--find <名字里的字>] [--bot <别的 Bot>] [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'in', 'when', 'by', 'kind', 'find', 'bot']
  }
]
