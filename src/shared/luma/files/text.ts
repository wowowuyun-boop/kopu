// Words of a text file whatever Windows program wrote them: Notepad and PowerShell still save UTF-16 or the
// computer's own Chinese encoding, which read as UTF-8 come out broken or as "not text".
const decode = (bytes: Uint8Array, encoding: string): string | null => {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** Zero bytes on one side only, as Latin letters in UTF-16 have. */
function bareUtf16(bytes: Uint8Array): string | null {
  const head = bytes.subarray(0, 4_096)
  let even = 0
  let odd = 0
  head.forEach((byte, at) => {
    if (byte === 0) {
      at % 2 === 0 ? (even += 1) : (odd += 1)
    }
  })
  const many = head.length / 20
  return bytes.length % 2 === 0 && odd > many && even === 0
    ? 'utf-16le'
    : bytes.length % 2 === 0 && even > many && odd === 0
      ? 'utf-16be'
      : null
}

/** The file's text; null when it is not text at all. */
export function textOf(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe && !(bytes[2] === 0 && bytes[3] === 0)) {
    return decode(bytes, 'utf-16le')
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decode(bytes, 'utf-16be')
  }
  const wide = bareUtf16(bytes)
  if (wide) {
    return decode(bytes, wide)
  }
  if (bytes.includes(0)) {
    return null
  }
  return decode(bytes, 'utf-8') ?? decode(bytes, 'gb18030') ?? new TextDecoder().decode(bytes)
}

/** The same of a file's beginning only, cut at a line's end: half a character at the cut would make the whole look like
 *  another encoding. */
export function textOfStart(bytes: Uint8Array, whole: boolean): string | null {
  const end = whole || bytes[0] === 0xff || bytes[0] === 0xfe ? bytes.length : bytes.lastIndexOf(10) + 1 || bytes.length
  return textOf(bytes.subarray(0, end - (whole ? 0 : end % 2 && (bytes[0] === 0xff || bytes[0] === 0xfe) ? 1 : 0)))
}

/** Rows of a comma or tab file: quotes, and commas or line ends inside them. Past `most` rows are only counted. */
export function textRows(text: string, mark: string, most = 50_000): { rows: string[][]; total: number } {
  const rows: string[][] = []
  let total = 0
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0
  while (at < text.length) {
    const row: string[] = []
    const keep = rows.length < most
    for (;;) {
      if (text[at] === '"') {
        let cell = ''
        let from = at + 1
        for (;;) {
          const end = text.indexOf('"', from)
          cell += text.slice(from, end < 0 ? undefined : end)
          at = end < 0 ? text.length : end + 1
          if (end < 0 || text[at] !== '"') {
            break
          }
          cell += '"'
          from = at + 1
        }
        // What follows the closing quote before the next mark still belongs to the cell.
        const rest = at
        while (at < text.length && text[at] !== mark && text[at] !== '\n') {
          at += 1
        }
        row.push(cell + text.slice(rest, at).replace(/\r$/, ''))
      } else {
        const start = at
        while (at < text.length && text[at] !== mark && text[at] !== '\n') {
          at += 1
        }
        if (keep) {
          row.push(text.slice(start, at).replace(/\r$/, ''))
        }
      }
      if (text[at] !== mark) {
        at += 1
        break
      }
      at += 1
    }
    total += 1
    if (keep) {
      rows.push(row)
    }
  }
  return { rows, total }
}

/** What parts the cells, by the first line: some Windows programs write semicolons. */
export function cellMark(text: string, path: string): string {
  if (/\.tsv$/i.test(path)) {
    return '\t'
  }
  const line = text.slice(0, 4_000).split('\n', 1)[0]!.replace(/"[^"]*"/g, '')
  const many = (sign: string): number => line.split(sign).length
  return [',', '\t', ';'].toSorted((a, b) => many(b) - many(a))[0]!
}
