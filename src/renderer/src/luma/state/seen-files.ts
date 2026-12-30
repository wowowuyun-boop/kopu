// 聊天里显示过的文件。以后它被移走或删掉，卡片还在，并说明找不到了。
const KEY = 'luma.files'
const KEPT = 600

function load(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(saved) ? saved.filter((path) => typeof path === 'string') : [])
  } catch {
    return new Set()
  }
}

const seen = load()

export const wasSeen = (path: string): boolean => seen.has(path.toLowerCase())

export function rememberFiles(paths: readonly string[]): void {
  const fresh = paths.map((path) => path.toLowerCase()).filter((path) => !seen.has(path))
  if (fresh.length === 0) {
    return
  }
  fresh.forEach((path) => seen.add(path))
  for (const path of seen) {
    if (seen.size <= KEPT) {
      break
    }
    seen.delete(path)
  }
  localStorage.setItem(KEY, JSON.stringify([...seen]))
}
