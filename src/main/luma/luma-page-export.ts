import { makeXlsx } from '../../cli/luma/make-table'
import { fieldsOf, type PageExport, type PageView } from '../../shared/luma/pages'

export function pageBytes({ title, rows, layout }: PageView, format: PageExport['format']): Buffer {
  const keys = fieldsOf(rows, layout)
  const values = [keys, ...rows.map((row) => keys.map((k) => row[k] ?? ''))]
  if (format === 'xlsx')
    return makeXlsx([{ name: title, rows: values.map((row) => row.map(String)), literal: values }])
  if (format === 'csv') {
    const csv = values
      .map((row) =>
        row
          .map((v) => {
            const s =
              typeof v === 'string' && /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/u.test(v)
                ? "'" + v
                : String(v)
            return '"' + s.replaceAll('"', '""') + '"'
          })
          .join(',')
      )
      .join('\r\n')
    return Buffer.from('\uFEFF' + csv + '\r\n')
  }
  const md = (v: unknown): string =>
    String(v)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replace(/[\\|`*[\]_!]/g, '\\$&')
      .replace(/\r\n?|\n/g, '<br>')
  const lines = values.map((row) => '| ' + row.map(md).join(' | ') + ' |')
  lines.splice(1, 0, '| ' + keys.map(() => '---').join(' | ') + ' |')
  return Buffer.from('# ' + md(title) + '\n\n' + lines.join('\n') + '\n')
}
