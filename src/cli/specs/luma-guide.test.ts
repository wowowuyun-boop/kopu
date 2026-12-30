import { expect, it } from 'vitest'
import { readCard } from '../../shared/luma/cards/card-format'
import { parseArgs, validateCommandAndFlags } from '../arguments/args'
import { formatCommandHelp, formatGroupHelp } from '../discovery/help'
import { LUMA_COMMAND_SPECS } from './luma'

const helpOf = (command: string): string => formatCommandHelp(LUMA_COMMAND_SPECS.find(({ path }) => path.join(' ') === command)!)

it('tells a Bot the long formats when it asks, with work for an example', () => {
  const guide = formatGroupHelp(LUMA_COMMAND_SPECS, ['luma'])
  expect(guide).toContain('table')
  expect(guide).toContain('--replace')
  expect(guide).not.toMatch(/午饭|晚饭|单词|喝水|旅行|贺卡|买菜|生日/)
  expect(helpOf('luma start')).toContain('--back')
  expect(helpOf('luma bot make')).toContain('多久一次、交什么')
  expect(helpOf('luma bot make')).not.toContain('--try')
  expect(formatGroupHelp(LUMA_COMMAND_SPECS, ['luma', 'bot'])).not.toContain('卡片')
})

it('still takes the --try of an older chat', () => {
  const asked = parseArgs(['luma', 'bot', 'make', '--name', '账本', '--job', '记账', '--try', '午饭 28；打车 35'])
  expect(() => validateCommandAndFlags(LUMA_COMMAND_SPECS, asked)).not.toThrow()
})

it('shows a card that can be drawn', () => {
  const guide = formatGroupHelp(LUMA_COMMAND_SPECS, ['luma'])
  const card = readCard(/\n(\{"createSurface".*\})\n/.exec(guide)?.[1] ?? '')
  expect(card).toMatchObject({ title: '首页先做哪版？', parts: [{ is: 'choices', many: false, items: [{ title: '简洁' }, { title: '信息密集' }] }] })
})
