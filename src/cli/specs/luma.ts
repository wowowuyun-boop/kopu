import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'
import { LUMA_BOOK_SPECS } from './luma-book'
import { LUMA_TALLY_SPECS } from './luma-tally'
import { MAKE_NOTES, START_NOTES } from './luma-guide'

/** For the Bots, whose rules name them; hidden from everybody else's help. */
export const LUMA_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['luma', 'start'],
    hidden: true,
    summary: '开一件费时间的事，交给临时工做',
    usage:
      "orca luma start --title <做什么> (--task <要求> | --task-file <path|->) [--brief <给主人看的一句要求>] [--file <要改的文件>]... [--back] [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'title', 'task', 'task-file', 'brief', 'file', 'back'],
    booleanFlags: ['back'],
    repeatableFlags: ['file'],
    notes: START_NOTES
  },
  {
    path: ['luma', 'add'],
    hidden: true,
    summary: '给正在做的事补充或更换要求',
    usage:
      'orca luma add <J编号> (--text <要求> | --text-file <path|->) [--brief <给主人看的一句要求>] [--replaces <all|R编号,R编号>] [--json]',
    positionalArgs: ['id'],
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'text', 'text-file', 'brief', 'replaces']
  },
  {
    path: ['luma', 'stop'],
    hidden: true,
    summary: '停掉一件事，或这个聊天背后的全部',
    usage: 'orca luma stop <J编号|all> [--json]',
    positionalArgs: ['id'],
    allowedFlags: [...GLOBAL_FLAGS, 'id']
  },
  {
    path: ['luma', 'jobs'],
    hidden: true,
    summary: '这个聊天派出去的事',
    usage: 'orca luma jobs [--json]',
    allowedFlags: [...GLOBAL_FLAGS]
  },
  {
    path: ['luma', 'deliver'],
    hidden: true,
    summary: '把做好的结果和文件交给主人',
    usage:
      "orca luma deliver (--summary <结果> | --summary-file <path|->) --checked <自查> [--rev <第几版要求>] [--file <文件> [--replaces <原文件>]]... [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'summary', 'summary-file', 'checked', 'rev', 'file', 'replaces'],
    repeatableFlags: ['file', 'replaces']
  },
  {
    path: ['luma', 'table'],
    hidden: true,
    summary: '一步做好一份表格文件，不用装东西',
    usage:
      "orca luma table --file <完整路径.xlsx|.csv> --rows '<列|列，一行一行>' [--sheet <名字> --rows <…>]... [--blank <空行数>] [--replace] [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'file', 'rows', 'rows-file', 'sheet', 'blank', 'replace'],
    booleanFlags: ['replace'],
    repeatableFlags: ['rows', 'sheet']
  },
  ...LUMA_TALLY_SPECS,
  {
    path: ['luma', 'connect'],
    hidden: true,
    summary: '要用的应用手上没有时，出一张连接卡，主人点一下就连上',
    usage: "orca luma connect '<应用名>' [--json]",
    positionalArgs: ['app'],
    allowedFlags: [...GLOBAL_FLAGS, 'app']
  },
  {
    path: ['luma', 'files'],
    hidden: true,
    summary: '以前交付过的文件',
    usage: 'orca luma files [--query <词>] [--all] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'query', 'all'],
    booleanFlags: ['all']
  },
  {
    path: ['luma', 'undo'],
    hidden: true,
    summary: '看改动前的留底，或改回去',
    usage: 'orca luma undo [<留底编号|J编号>] [--json]',
    positionalArgs: ['id'],
    allowedFlags: [...GLOBAL_FLAGS, 'id']
  },
  {
    path: ['luma', 'recall'],
    hidden: true,
    summary: '查每个 Bot 记得的事',
    usage: "orca luma recall '<关键词，近义词也写上>' [--json]",
    positionalArgs: ['query'],
    allowedFlags: [...GLOBAL_FLAGS, 'query']
  },
  {
    path: ['luma', 'ask'],
    hidden: true,
    summary: '问另一个 Bot 一次，或把要记进它那份的事转给它',
    usage: "orca luma ask '<Bot 名字>' '<问题>' [--json]",
    positionalArgs: ['bot', 'question'],
    allowedFlags: [...GLOBAL_FLAGS, 'bot', 'question']
  },
  {
    path: ['luma', 'bot', 'make'],
    hidden: true,
    summary: '出一张建 Bot 卡，等主人点创建',
    usage:
      "orca luma bot make --name <名字> --job <完整职责> [--never <不做什么>] [--voice <怎么说话>] [--wake <什么时候醒>] [--why <asked|always|repeat|other>] [--kind <哪类事>] [--bot <已有的 Bot>] [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'name', 'job', 'never', 'voice', 'wake', 'why', 'kind', 'asked', 'bot'],
    ignoredFlags: ['try'],
    notes: MAKE_NOTES
  },
  {
    path: ['luma', 'bot', 'show'],
    hidden: true,
    summary: '看一个 Bot 的分工和规则',
    usage: "orca luma bot show --bot <名字> [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'bot']
  },
  {
    path: ['luma', 'bot', 'edit'],
    hidden: true,
    summary: '写好要改的规矩，等主人点头',
    usage: "orca luma bot edit --bot <名字> [--name <新名字>] [--job <主要管什么>] [--wake <什么时候醒>] [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'bot', 'name', 'job', 'never', 'voice', 'wake']
  },
  {
    path: ['luma', 'bot', 'undo'],
    hidden: true,
    summary: '把一个 Bot 的规矩改回上一版',
    usage: "orca luma bot undo --bot <名字> [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'bot']
  },
  {
    path: ['luma', 'bot', 'apply'],
    hidden: true,
    summary: '主人点头后改规矩',
    usage: "orca luma bot apply [--json]",
    allowedFlags: [...GLOBAL_FLAGS]
  },
  ...LUMA_BOOK_SPECS
]

export const LUMA_COMMAND_KEYS = LUMA_COMMAND_SPECS.map((spec) => spec.path.join(' '))
