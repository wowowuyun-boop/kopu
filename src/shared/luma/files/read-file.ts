// One file's bytes to what is shown of it. Says why when it can't. Nothing in a file is ever run or fetched.
import { LumaFileTrouble } from './file-trouble'
import { isOldOffice, OldOfficeFile, openXls } from './xls'
import { openXlsx } from './xlsx'
import { openSlides, type Slides } from './slides'
import { sheetOfText, type Workbook } from './sheets'
import { openWord, type WordText } from './word'
import { plainXml } from './xml'

export type LumaOfficeKind = 'sheet' | 'word' | 'slides'
export const officeKind = (path: string): LumaOfficeKind | null =>
  /\.(xlsx|xlsm|xltx|xltm|xls|xlt)$/i.test(path) ? 'sheet' : /\.(docx|docm|dotx|dotm)$/i.test(path) ? 'word' : /\.(pptx|pptm|ppsx|potx)$/i.test(path) ? 'slides' : null

const isZip = (bytes: Uint8Array): boolean => bytes[0] === 0x50 && bytes[1] === 0x4b

/** An office file with a password, or one of the old kinds under a new name. */
function newOffice(bytes: Uint8Array): void {
  if (bytes.length === 0) {
    throw new LumaFileTrouble('empty')
  }
  if (isOldOffice(bytes)) {
    throw new LumaFileTrouble(new OldOfficeFile(bytes).has('EncryptedPackage') ? 'locked' : 'unknown')
  }
  if (!isZip(bytes)) {
    throw new LumaFileTrouble('broken')
  }
}

export function readWorkbook(bytes: Uint8Array): Workbook {
  if (bytes.length > 0 && isOldOffice(bytes)) {
    return openXls(bytes)
  }
  if (isZip(bytes)) {
    return openXlsx(bytes)
  }
  // Many websites hand out a page, or plain text, and call it .xls.
  const text = bytes.length > 0 ? webTable(bytes) : null
  if (text) {
    return text
  }
  newOffice(bytes)
  throw new LumaFileTrouble('broken')
}

function webTable(bytes: Uint8Array): Workbook | null {
  let page: string
  try {
    page = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    page = new TextDecoder('gb18030').decode(bytes)
  }
  if (!/<table\b/i.test(page.slice(0, 200_000))) {
    return null
  }
  const rows = [...page.matchAll(/<tr\b[^>]*>([\s\S]*?)(?=<\/tr>|<tr\b|<\/table>)/gi)].map(([, row]) =>
    [...row!.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)(?=<\/t[dh]>|<t[dh]\b|$)/gi)].map(([, cell]) =>
      plainXml(cell!.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ')).trim()
    )
  )
  return { names: ['表格'], first: 0, read: (_at, most) => sheetOfText(rows.slice(0, most?.rows ?? 50_000), rows.length) }
}

export function readWord(bytes: Uint8Array): WordText {
  newOffice(bytes)
  return openWord(bytes)
}

export function readSlides(bytes: Uint8Array, most?: number): Slides {
  newOffice(bytes)
  return openSlides(bytes, most)
}
