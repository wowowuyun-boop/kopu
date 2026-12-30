import { expect, it } from 'vitest'
import { handedPaths, tablePaths } from './handed-files'

it('keeps a name with a space in it whole, however it is marked', () => {
  expect(handedPaths('做好了：[预算](<C:\\a\\家庭预算 2026.xlsx>)，还有 `行程 三天.docx` 和「合同 定稿.pdf」', [])).toEqual(['C:\\a\\家庭预算 2026.xlsx', '行程 三天.docx', '合同 定稿.pdf'])
  expect(handedPaths('放在 报告.pdf 里，另有 `a.csv`', [])).toEqual(['报告.pdf', 'a.csv'])
})

it('finds the name however a reply dresses it', () => {
  // As it was really said.
  expect(handedPaths('表格已经建好：**表格.xlsx**。点击「打开」就能看到，里面包含表头（序号、名称、数量、备注）和 20 行空行。如果想把列名换成你要的，告诉我就行。', [])).toEqual(['表格.xlsx'])
  const dressed = [
    '**表格.xlsx**', '*表格.xlsx*', '***表格.xlsx***', '__表格.xlsx__', '_表格.xlsx_', '`表格.xlsx`', '**`表格.xlsx`**', '~~表格.xlsx~~',
    '「表格.xlsx」', '『表格.xlsx』', '【表格.xlsx】', '《表格.xlsx》', '〈表格.xlsx〉', '“表格.xlsx”', '‘表格.xlsx’', '"表格.xlsx"', "'表格.xlsx'",
    '（表格.xlsx）', '(表格.xlsx)', '[表格.xlsx]', '**「表格.xlsx」**', '「**表格.xlsx**」', ' 表格.xlsx '
  ]
  for (const name of dressed) {
    for (const said of [`做好了：${name}。`, `做好了，${name}，看看`, `做好了${name}！`, `- ${name}`, `${name}`, `文件是${name}；还有别的`]) {
      expect([said, handedPaths(said, [])]).toEqual([said, ['表格.xlsx']])
    }
  }
  for (const mark of ['，', '。', '；', '：', '、', '！', '？', ',', '—', '…']) {
    expect(handedPaths(`好了${mark}表格.xlsx${mark}完`, [])).toContain('表格.xlsx')
  }
})

it('takes the marks off and nothing of the name', () => {
  expect(handedPaths('**C:\\我的 文件\\12月 花销（定稿）.xlsx**', [])).toContain('C:\\我的 文件\\12月 花销（定稿）.xlsx')
  expect(handedPaths('**做好了 表格.xlsx**', [])).toContain('表格.xlsx')
  expect(handedPaths('a_b.csv 和 sales_2026_12.xlsx', [])).toEqual(['a_b.csv', 'sales_2026_12.xlsx'])
  expect(handedPaths('【12月】花销.xlsx', [])).toEqual(['【12月】花销.xlsx'])
  expect(handedPaths('[表格.xlsx](C:\\a\\表格.xlsx) 和 [预算](<C:\\a b\\预算.xlsx>)', [])).toEqual(['C:\\a\\表格.xlsx', 'C:\\a b\\预算.xlsx'])
  expect(handedPaths('**重点**：别用 *旧的* 办法，3*4=12，a*b', [])).toEqual([])
})

it('knows the table a command made', () => {
  expect(tablePaths({ input: { command: "orca luma table --file 'C:\\h\\记 账.xlsx' --rows '日期|金额\n2026-12-26|5'" } })).toEqual(['C:\\h\\记 账.xlsx'])
  expect(tablePaths({ input: { command: "orca luma deliver --file 'C:\\h\\a.xlsx'" } })).toEqual([])
})
