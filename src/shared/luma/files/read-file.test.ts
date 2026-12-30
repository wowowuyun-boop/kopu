import { strToU8, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { LumaFileTrouble } from './file-trouble'
import { listPacked, PackedFile } from './packed'
import { readSlides, readWord, readWorkbook } from './read-file'

const packed = (parts: Record<string, string | Uint8Array>): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([name, part]) => [name, typeof part === 'string' ? strToU8(part) : part])))
const list = (bytes: Uint8Array) => listPacked(async (offset, length) => bytes.subarray(offset, offset + length), bytes.length)
const trouble = (run: () => unknown): string => {
  try {
    run()
    return 'none'
  } catch (error) {
    return error instanceof LumaFileTrouble ? error.kind : String(error)
  }
}
const workbook = (sheet: string, sheets = '<sheet name="一月" r:id="r1"/>'): Uint8Array =>
  packed({
    'xl/workbook.xml': `<workbook><sheets>${sheets}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="x/worksheet" Target="/xl/worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': sheet
  })

it('reads a sheet: joined cells, saved results, formulas nobody worked out, and where it was cut', () => {
  const rows = '<row r="1"><c r="A1" t="inlineStr"><is><t>合计</t></is></c></row><row r="2"><c r="A2"><f>1+1</f><v>2</v></c><c r="B2"><f>SUM(A1:A2)</f><v></v></c></row><row r="9"><c r="A9"><v>1</v></c></row>'
  const book = readWorkbook(workbook(`<worksheet><cols><col min="1" max="1" width="20"/></cols><sheetData>${rows}</sheetData><mergeCells><mergeCell ref="A1:B1"/></mergeCells></worksheet>`, '<sheet name="一月" r:id="r1"/><sheet name="藏着" state="hidden" r:id="r2"/>'))
  expect(book.names).toEqual(['一月'])
  const sheet = book.read(0)
  expect(sheet.rows[1]?.cells).toEqual(['2', '=SUM(A1:A2)'])
  expect(sheet).toMatchObject({ uncounted: true, total: 9, merges: [{ top: 0, left: 0, bottom: 0, right: 1 }], widths: { 0: 145 } })
  expect(book.read(0, { rows: 2, cells: 100, columns: 10 })).toMatchObject({ total: 9, rows: { length: 2 }, merges: [{ right: 1 }] })
})

it('says what is wrong with a file instead of showing half of it', () => {
  expect(trouble(() => readWorkbook(new Uint8Array()))).toBe('empty')
  expect(trouble(() => readWorkbook(strToU8('hello')))).toBe('broken')
  expect(trouble(() => readWord(workbook('<worksheet/>')))).toBe('broken')
  expect(trouble(() => readSlides(packed({ 'a.txt': 'x' })))).toBe('broken')
})

it('stops a part that unpacks to far more than it should, whatever it claims', () => {
  const bomb = packed({ 'big.xml': new Uint8Array(3_000_000) })
  // The list says one byte; what comes out is counted.
  const at = bomb.findLastIndex((byte, place) => byte === 0x50 && bomb[place + 1] === 0x4b && bomb[place + 2] === 1)
  new DataView(bomb.buffer, bomb.byteOffset).setUint32(at + 24, 1, true)
  expect(trouble(() => new PackedFile(bomb).read('big.xml', 1_000_000))).toBe('huge')
  expect(trouble(() => new PackedFile(bomb, { most: 2_000_000 }).read('big.xml'))).toBe('huge')
})

it('lists an archive without unpacking it, names from Chinese Windows included', async () => {
  const { entries } = await list(packed({ '材料/合同.pdf': 'abc', '../../跑出去.txt': 'x' }))
  expect(entries.map(({ name, size }) => [name, size])).toEqual([['材料/合同.pdf', 3], ['../../跑出去.txt', 1]])
  // 照片 as GBK writes it.
  const old = packed({ 'AAAA.txt': 'x' })
  for (let at = 0; at < old.length - 4; at += 1) {
    if (old.subarray(at, at + 4).every((byte) => byte === 0x41)) {
      old.set([0xd5, 0xd5, 0xc6, 0xac], at)
    }
  }
  expect((await list(old)).entries[0]?.name).toBe('照片.txt')
  await expect(list(strToU8('not an archive at all'))).rejects.toMatchObject({ kind: 'broken' })
})

it('never follows a document to anything outside it', () => {
  const word = readWord(
    packed({
      'word/document.xml': '<!DOCTYPE x [<!ENTITY e SYSTEM "file:///c:/a">]><w:document><w:body><w:p><w:hyperlink r:id="r1"><w:r><w:t>看&e;这里</w:t></w:r></w:hyperlink><w:r><w:drawing><a:blip r:embed="r2"/></w:drawing></w:r></w:p></w:body></w:document>',
      'word/_rels/document.xml.rels': '<Relationships><Relationship Id="r1" Type="x/hyperlink" Target="https://a.com" TargetMode="External"/><Relationship Id="r2" Type="x/image" Target="https://a.com/x.png" TargetMode="External"/></Relationships>'
    })
  )
  expect(word.pictures).toEqual({})
  expect(JSON.stringify(word)).not.toContain('a.com')
})
