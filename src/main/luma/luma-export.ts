// The owner's own look at the log, and the copy they save to hand over. What is saved is exactly what they were shown.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import type { DiagnosticView } from '../../shared/luma/diagnostics'
import { clean, MAX, paths } from './luma-diagnostics'

function readRows(root: string): Record<string, unknown>[] {
  const { file, old } = paths(root)
  return [old, file]
    .filter((path) => existsSync(path) && statSync(path).size <= 2 * MAX)
    .flatMap((path) => readFileSync(path, 'utf8').split('\n'))
    .flatMap((line): Record<string, unknown>[] => {
      try {
        const row = clean(JSON.parse(line))
        return row ? [row] : []
      } catch {
        // The last line may be cut short by a power loss.
        return []
      }
    })
}

export function diagnostics(
  root: string,
  action: 'view' | 'clear' | 'on' | 'off' | 'export',
  note = '',
  revision = ''
): DiagnosticView {
  const { off, file, old } = paths(root)
  if (action === 'off') {
    writeFileSync(off, '')
  } else if (action === 'on') {
    rmSync(off, { force: true })
  } else if (action === 'clear') {
    rmSync(file, { force: true })
    rmSync(old, { force: true })
  }
  const rows = readRows(root)
  const totals: Record<string, number> = {}
  for (const { event, step } of rows) {
    if (event === 'feature' && typeof step === 'string') {
      totals[step] = (totals[step] ?? 0) + 1
    }
  }
  const text = rows.map((row) => JSON.stringify(row)).join('\n')
  const digest = createHash('sha256').update(text).digest('hex')
  let folder: string | null = null
  if (action === 'export' && revision === digest) {
    folder = join(root, 'exports')
    mkdirSync(folder, { recursive: true })
    const zip = zipSync({ 'diagnostics.jsonl': strToU8(text), 'note.txt': strToU8(note.slice(0, 300)) })
    writeFileSync(join(folder, `Kopu-${Date.now()}.zip`), zip, { flag: 'wx' })
  }
  return { enabled: !existsSync(off), text, revision: digest, folder, totals }
}
