import { strToU8, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { textRows } from '../../shared/luma/files/text'
import { officePeek } from './luma-peek'

const packed = (parts: Record<string, string>): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, strToU8(text)])))

const LINKED = '<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="x/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="r3" Type="x/styles" Target="styles.xml"/></Relationships>'
const book = (sheet: string, words = '', more = '', own = ''): Uint8Array =>
  packed({
    'xl/workbook.xml': `<workbook>${own}<sheets><sheet name="账" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': LINKED,
    'xl/sharedStrings.xml': `<sst>${words}</sst>`,
    'xl/styles.xml': `<styleSheet>${more}</styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`
  })

it('reads the first cells of a workbook where they stand, shared words and gaps included', () => {
  const file = book(
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"/><row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3"/><c r="C3"><v>1500</v></c></row>',
    '<si><t>项目</t></si><si><r><t>预</t></r><r><t>算</t></r></si><si><t>吃饭 &amp; 喝茶</t></si>'
  )
  expect(officePeek('账本.xlsx', file)).toEqual({ kind: 'table', rows: [['项目', '', '预算'], ['吃饭 & 喝茶', '', '1500']] })
})

it('writes days as the table does, not as numbers', () => {
  const styles = '<numFmts><numFmt numFmtId="170" formatCode="yyyy&quot;年&quot;m&quot;月&quot;d&quot;日&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="170"/></cellXfs>'
  const row = '<row r="1"><c r="A1" s="1"><v>46377</v></c><c r="B1" s="2"><v>46377</v></c></row>'
  expect(officePeek('账本.xlsx', book(row, '', styles))).toEqual({ kind: 'table', rows: [['2026/12/21', '2026年12月21日']] })
  const old = '<row r="1"><c r="A1" s="1"><v>44915</v></c></row>'
  expect(officePeek('老账本.xlsx', book(old, '', styles, '<workbookPr date1904="1"/>'))).toEqual({ kind: 'table', rows: [['2026/12/21']] })
})

it('reads a document’s lines, and nothing from one that has none', () => {
  const text = packed({ 'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>北京三日</w:t></w:r></w:p><w:p/><w:p><w:pPr/><w:r><w:t xml:space="preserve">周三 </w:t></w:r><w:r><w:t>高铁</w:t></w:r></w:p></w:body></w:document>' })
  expect(officePeek('行程.docx', text)).toEqual({ kind: 'page', lines: ['北京三日', '周三 高铁'] })
  expect(officePeek('空.docx', packed({ 'word/document.xml': '<w:document><w:body><w:p/></w:body></w:document>' }))).toBeNull()
})

it('keeps commas and line ends inside quotes', () => {
  expect(textRows('项目,备注\r\n"早, 晚","他说""好""\n走"', ',')).toEqual({ rows: [['项目', '备注'], ['早, 晚', '他说"好"\n走']], total: 2 })
  expect(textRows('a\nb\nc\n', ',', 1)).toEqual({ rows: [['a']], total: 3 })
})
