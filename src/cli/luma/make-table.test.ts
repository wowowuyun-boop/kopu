import { expect, it } from 'vitest'
import { makeCsv, makeXlsx, rowsOfText } from './make-table'
import { openXlsx } from '../../shared/luma/files/xlsx'

const TEXT = '日期|项目|单价|数量|金额\n2026-12-26|买菜 <鲜>&"好"|¥12.5|2|=C2*D2\n2026/12/27|打车|¥1,030|1|=C3*D3\n合计||||=SUM(E2:E3)'
const seen = (bytes: Uint8Array, at = 0): string[][] => {
  const book = openXlsx(bytes)
  const { rows } = book.read(at, { rows: 100, cells: 5_000, columns: 50 })
  return Array.from(rows, (row) => Array.from(row?.cells ?? [], (cell) => cell ?? ''))
}

it('makes a workbook that reads back as it was written, sums worked out', () => {
  expect(seen(makeXlsx([{ name: '12月/花销', rows: rowsOfText(TEXT) }]))).toEqual([
    ['日期', '项目', '单价', '数量', '金额'],
    ['2026-12-26', '买菜 <鲜>&"好"', '¥12.50', '2', '¥25.00'],
    ['2026-12-27', '打车', '¥1,030.00', '1', '¥1,030.00'],
    ['合计', '', '', '', '¥1,055.00']
  ])
})

it('keeps numbers that are names as words, and runs nothing that is no plain sum', () => {
  const rows = rowsOfText("名字|电话|编号|占比|算\n甲|13800138000|007|63%|=HYPERLINK(\"http://a\")\n乙|x|y|z|=cmd|' /C calc'!A0\n丙|||| =E4".replace("=cmd|'", "=cmd\\|'"))
  const [, one, two, three] = seen(makeXlsx([{ name: '', rows }]))
  expect(one).toEqual(['甲', '13800138000', '007', '63%', '=HYPERLINK("http://a")'].map((cell) => (cell === '63%' ? '63.00%' : cell)))
  expect(two?.[4]).toBe("=cmd|' /C calc'!A0")
  expect(three?.[4]).toBe('=E4')
  expect(new TextDecoder().decode(makeCsv({ name: '', rows }))).toContain(`"'=HYPERLINK(""http://a"")"`)
})

it('takes a Markdown table, several sheets, and empty rows to fill in', () => {
  expect(rowsOfText('| 事项 | 时间 |\n| --- | :---: |\n| 洗牙 | 9:00 |\n| 买票')).toEqual([['事项', '时间'], ['洗牙', '9:00'], ['买票', '']])
  const bytes = makeXlsx([{ name: '清单', rows: [['事项']] }, { name: '清单', rows: [['日程'], ['开会']] }], 3)
  expect(openXlsx(bytes).names).toEqual(['清单', '清单 2'])
  expect(seen(bytes, 1)[1]).toEqual(['开会'])
  expect(new TextDecoder().decode(makeCsv({ name: '', rows: [['a', 'b']] }, 1))).toBe('a,b\r\n,\r\n')
})
