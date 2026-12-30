export type LumaTask = {
  id: string
  task_title?: string | null
  display_name?: string | null
  spec: string
  status: string
  result?: string | null
  created_at: string | number
  completed_at?: string | number | null
  assignee_handle?: string | null
}

/** SQLite's `datetime('now')` is UTC without a zone; a bare parse would read it as local time. */
export function taskTimeMs(value: string | number): number {
  if (typeof value === 'number') {
    return value
  }
  const zoned = /(?:Z|[+-]\d\d:?\d\d)$/i.test(value) ? value : `${value.replace(' ', 'T')}Z`
  return Date.parse(zoned)
}

/** What a worker reported, out of the stored completion record; plain text passes through. */
export function taskResultText(result: string | null | undefined): string {
  const raw = result?.trim()
  if (!raw?.startsWith('{')) {
    return raw ?? ''
  }
  try {
    const record: unknown = JSON.parse(raw)
    const read = (key: string): string => {
      const value = record && typeof record === 'object' ? Reflect.get(record, key) : undefined
      return typeof value === 'string' ? value.trim() : ''
    }
    return read('body') || read('subject') || raw
  } catch {
    return raw
  }
}
