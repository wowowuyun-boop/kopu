// 收起后聊天右上角「动态」按钮的状态机、文件短句分类与已看时间戳持久化。
// 规则：黄（等你决定）优先于蓝点（新做好的文件）；新文件到达时先冒 3 秒短句再缩回「动态」+ 蓝点；
// 启动、切 Bot、重启不补冒；打开「动态」看过后蓝点消失且重启不复现；正在做不提醒。
import { useCallback, useEffect, useRef, useState } from 'react'

export const TODAY_SEEN_KEY = 'luma.today.files.seen'
export const TODAY_PHRASE_MS = 3_000
/** Tolerance for clock skew between file creation/turn end and app startup; older backfilled chats never pop. */
export const TODAY_PHRASE_SLACK_MS = 60_000

const normalizeFileKey = (path: string): string => path.replaceAll('/', '\\').toLowerCase()

export type MadeFilePhraseKind = '表格' | '文档' | '图片' | '网页' | '文件'

const PHRASE_KINDS: readonly (readonly [MadeFilePhraseKind, RegExp])[] = [
  ['表格', /\.(xlsx?|xlsm|xltx|xltm|csv|tsv|ods|numbers)$/i],
  ['网页', /\.html?$/i],
  ['图片', /\.(png|jpe?g|webp|gif|svg|avif|bmp|heic|heif|ico|tiff?)$/i],
  ['文档', /\.(docx?|docm|dotx|dotm|pdf|md|markdown|txt|rtf|odt|pptx?|pptm|ppsx|potx|key|pages)$/i]
]

export function madeFilePhraseKind(path: string): MadeFilePhraseKind {
  return PHRASE_KINDS.find(([, re]) => re.test(path.trim()))?.[0] ?? '文件'
}

export function formatNewFilesPhrase(files: readonly { path: string }[]): string {
  if (files.length === 0) {
    return ''
  }
  if (files.length === 1) {
    return `${madeFilePhraseKind(files[0]!.path)}已生成`
  }
  return `${files.length} 个文件已生成`
}

export type TodayPillState = 'idle' | 'new' | 'wait'

export type TodayPillVisual = {
  state: TodayPillState
  text: string
  showDot: boolean
  isPhrase: boolean
  ariaLabel: string
}

export function computeTodayPill(input: {
  waitingCount: number
  hasUnseenFiles: boolean
  activePhrase: string | null
}): TodayPillVisual {
  const { waitingCount, hasUnseenFiles, activePhrase } = input
  if (waitingCount > 0) {
    const text = waitingCount > 1 ? `${waitingCount} 项待确认` : '待确认'
    return {
      state: 'wait',
      text,
      showDot: false,
      isPhrase: false,
      ariaLabel: waitingCount > 1 ? `动态：有 ${waitingCount} 项待确认` : '动态：有 1 项待确认'
    }
  }
  if (activePhrase) {
    return {
      state: 'new',
      text: activePhrase,
      showDot: true,
      isPhrase: true,
      ariaLabel: `动态：${activePhrase}`
    }
  }
  if (hasUnseenFiles) {
    return {
      state: 'new',
      text: '动态',
      showDot: true,
      isPhrase: false,
      ariaLabel: '动态：有未查看的新文件'
    }
  }
  return {
    state: 'idle',
    text: '动态',
    showDot: false,
    isPhrase: false,
    ariaLabel: '打开动态'
  }
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function getStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function readTodaySeenAt(storage: StorageLike | null = getStorage()): number {
  if (!storage) return 0
  try {
    const raw = Number(storage.getItem(TODAY_SEEN_KEY))
    return Number.isFinite(raw) && raw > 0 ? raw : 0
  } catch {
    return 0
  }
}

export function writeTodaySeenAt(at: number, storage: StorageLike | null = getStorage()): void {
  if (!storage || !(at > 0)) return
  try {
    storage.setItem(TODAY_SEEN_KEY, String(at))
  } catch {
    // ignore quota errors
  }
}

export type PillFileRef = {
  id: string
  path: string
  at: number
}

/**
 * Lives in LumaShell (above Bot-keyed ChatHead) so switching Bots never resets the baseline
 * or re-triggers the 3s phrase, and opening 「动态」 marks all files seen persistently.
 */
export function useTodayPillController({
  loaded,
  files,
  waitingCount,
  panelOpen,
  pillVisible,
  now = Date.now
}: {
  /** False until the initial made-files list has been read from backend. */
  loaded: boolean
  /** Today's existing files, newest first. */
  files: readonly PillFileRef[]
  waitingCount: number
  /** True while the right-hand 「动态」 panel is open. */
  panelOpen: boolean
  /** True when the collapsed 「动态」 pill button is currently shown (rightSlot === null). */
  pillVisible: boolean
  /** Clock provider for deterministic testing. */
  now?: () => number
}): {
  visual: TodayPillVisual
  popSeq: number
  markSeenNow: () => void
} {
  const [seenAt, setSeenAt] = useState<number>(() => readTodaySeenAt())
  const [activePhrase, setActivePhrase] = useState<string | null>(null)
  const [popSeq, setPopSeq] = useState(0)
  const seenAtRef = useRef(seenAt)
  const nowRef = useRef(now)
  useEffect(() => {
    seenAtRef.current = seenAt
    nowRef.current = now
  })

  const mountedAtRef = useRef<number>(now())
  const baselineReadyRef = useRef(false)
  const knownAtByPathRef = useRef(new Map<string, number>())
  const burstRef = useRef<PillFileRef[]>([])
  const timerRef = useRef<number | null>(null)
  const prevWaitingRef = useRef(waitingCount)

  const clearPhrase = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    burstRef.current = []
    setActivePhrase(null)
  }, [])

  const newestAt = files.reduce((max, f) => (f.at > max ? f.at : max), 0)

  const markSeenNow = useCallback(() => {
    clearPhrase()
    const next = Math.max(seenAt, newestAt, now())
    if (next > seenAt) {
      writeTodaySeenAt(next)
      setSeenAt(next)
    }
  }, [clearPhrase, newestAt, seenAt, now])

  // Opening 「动态」 immediately clears unread dot & persists seenAt up to now so backfilled older chats never re-alert.
  useEffect(() => {
    if (!panelOpen || !loaded) return
    clearPhrase()
    // Once as it opens and once for each newer file. Following `seenAt` too, each marking asked for the next: on a busy
    // computer the clock had moved on every time, and the whole window came down (React 185).
    const target = Math.max(seenAtRef.current, newestAt, nowRef.current())
    if (target > seenAtRef.current) {
      writeTodaySeenAt(target)
      setSeenAt(target)
    }
  }, [panelOpen, loaded, newestAt, clearPhrase])

  // Detect ONLY truly newly arrived files after initial load baseline is established.
  // Files backfilled from older chats after upgrade (at < mountedAt - slack) never pop a short phrase.
  useEffect(() => {
    if (!loaded) return
    if (!baselineReadyRef.current) {
      baselineReadyRef.current = true
      for (const file of files) {
        const key = normalizeFileKey(file.path)
        const prev = knownAtByPathRef.current.get(key) ?? 0
        if (file.at > prev) {
          knownAtByPathRef.current.set(key, file.at)
        }
      }
      if (seenAt === 0) {
        // First time ever: pre-existing files are not news.
        const initialSeen = Math.max(newestAt, now(), 1)
        writeTodaySeenAt(initialSeen)
        setSeenAt(initialSeen)
      }
      return
    }

    const fresh: PillFileRef[] = []
    const freshFloor = mountedAtRef.current - TODAY_PHRASE_SLACK_MS
    for (const file of files) {
      const key = normalizeFileKey(file.path)
      const prevAt = knownAtByPathRef.current.get(key) ?? 0
      if (file.at > prevAt) {
        knownAtByPathRef.current.set(key, file.at)
        if (file.at > seenAt && file.at >= freshFloor) {
          fresh.push(file)
        }
      }
    }

    if (fresh.length === 0) {
      return
    }

    if (panelOpen) {
      const next = Math.max(seenAt, ...fresh.map((f) => f.at))
      if (next > seenAt) {
        writeTodaySeenAt(next)
        setSeenAt(next)
      }
      return
    }

    // Batch files arriving together (or within an active 3s window) into a single phrase burst.
    if (pillVisible && waitingCount === 0) {
      const wasBursting = burstRef.current.length > 0
      burstRef.current = [...burstRef.current, ...fresh]
      setActivePhrase(formatNewFilesPhrase(burstRef.current))
      if (!wasBursting) {
        setPopSeq((n) => n + 1)
      }
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        burstRef.current = []
        setActivePhrase(null)
      }, TODAY_PHRASE_MS)
    }
  }, [loaded, files, seenAt, newestAt, panelOpen, pillVisible, waitingCount, now])

  // Gentle pop when a waiting decision arrives while the collapsed pill is visible.
  useEffect(() => {
    const prev = prevWaitingRef.current
    prevWaitingRef.current = waitingCount
    if (waitingCount > prev && pillVisible) {
      clearPhrase()
      setPopSeq((n) => n + 1)
    }
  }, [waitingCount, pillVisible, clearPhrase])

  useEffect(() => () => clearPhrase(), [clearPhrase])

  const hasUnseenFiles = loaded && files.some((f) => f.at > seenAt)
  const visual = computeTodayPill({
    waitingCount,
    hasUnseenFiles,
    activePhrase: pillVisible ? activePhrase : null
  })

  return { visual, popSeq, markSeenNow }
}
