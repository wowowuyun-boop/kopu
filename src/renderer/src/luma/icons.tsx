const PATHS = {
  search: 'M10.8 4.500a6.3 6.3 0 1 0 0 12.6 6.3 6.3 0 0 0 0-12.600ZM15.6 15.600l4.4 4.4',
  plus: 'M12 5v14M5 12h14',
  up: 'M12 19V5.500M6 11.500l6-6 6 6',
  fold: 'M7.5 5h9a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4ZM9.5 5v14M16 9.5 13.5 12l2.5 2.5',
  open: 'M7.5 5h9a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4ZM9.5 5v14M13.5 9.5 16 12l-2.5 2.5',
  chat: 'M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4ZM4 8l8 4 8-4M12 12v8',
  clock: 'M12 3.500a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM12 7v5l3.5 2',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0ZM12 17v4',
  bars: 'M5 20v-7M12 20V5M19 20V10',
  menu: 'M4.5 7h15M4.5 12h15M4.5 17h15',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6.500 11h11a1.500 1.500 0 0 1 1.500 1.500V18a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 5 18v-5.500A1.500 1.500 0 0 1 6.500 11Z',
  sound: 'M4 10v4h3.500l4.500 4V6L7.500 10ZM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11',
  play: 'M8 5.500v13l10.500-6.500Z',
  add: 'M12 3.500a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM12 8.500v7M8.5 12h7',
  left: 'M19 12H5.500M11.5 6l-6 6 6 6',
  right: 'm9.5 6 6 6-6 6',
  chevronsRight: 'm7 7 5 5-5 5M13 7l5 5-5 5',
  down: 'm6 9.5 6 6 6-6',
  updown: 'm8 9.5 4-4 4 4M8 14.500l4 4 4-4',
  gear: 'M4 7.500h9M18 7.500h2M4 16.500h2M11 16.500h9M15.500 5a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5ZM8.500 14a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5Z',
  user: 'M12 4.500a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.5 20c.8-3.7 3.8-5.8 7.5-5.800s6.7 2.1 7.5 5.8',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 3.500v1.800M12 18.700v1.800M3.5 12h1.800M18.7 12h1.800M6 6l1.3 1.300M16.7 16.7 18 18M18 6l-1.3 1.300M7.3 16.7 6 18',
  shield: 'M12 3.5 5 6.200v5.300c0 4.3 2.9 7.3 7 9 4.1-1.7 7-4.7 7-9V6.200ZM9 12l2.2 2.200L15.2 10',
  note: 'M8 3.500h8a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3ZM9 8.500h6M9 12h6M9 15.500h3.5',
  info: 'M12 3.500a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM12 11v5M12 8v.01',
  close: 'M7 7l10 10M17 7 7 17',
  forward: 'M5 12h13.500M12.5 6l6 6-6 6',
  again: 'M19 12a7 7 0 1 1-2.2-5.100M19 4v4.500h-4.5',
  check: 'm6 12.5 4 4 8-9',
  dots: 'M6 12h.01M12 12h.01M18 12h.01',
  wide: 'M13.5 5H19v5.500M10.5 19H5v-5.500M19 5l-6 6M5 19l6-6',
  narrow: 'M19 10.500h-5.500V5M5 13.500h5.500V19M13.5 10.500 19.500 4.500M10.5 13.500l-6 6',
  globe: 'M12 3.500a8.5 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17ZM3.500 12h17M12 3.500c2.500 2.300 3.500 5.200 3.500 8.500s-1 6.200-3.500 8.500c-2.500-2.300-3.500-5.200-3.500-8.500s1-6.200 3.500-8.500Z',
  screen: 'M4.500 6.500h15v11h-15ZM8 10l2 2-2 2M12.500 14H16',
  images: 'M5 7.500h11a1.500 1.500 0 0 1 1.500 1.500v9a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 18V9A1.500 1.500 0 0 1 5 7.500ZM7 4.500h12a1.500 1.500 0 0 1 1.500 1.500v9.500M4 17l3.500-3.500 3 3 2.500-2.500 4 4',
  folder: 'M4 7.500A1.500 1.500 0 0 1 5.500 6H9l2 2.500h7.500A1.500 1.500 0 0 1 20 10v7a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 17Z',
  save: 'M12 4.500V15M7.500 10.500 12 15l4.500-4.500M5 15.500V19h14v-3.500',
  pen: 'M5 19l.9-3.800L15.7 5.400a1.9 1.9 0 0 1 2.7 0l.2.2a1.9 1.9 0 0 1 0 2.700L8.8 18.100Z',
  bin: 'M5 7h14M9.5 7V4.800h5V7M7 7l.8 12.200h8.400L17 7',
  upload: 'M12 16V5.500M7.5 9.5 12 5l4.5 4.500M5 15.500V19h14v-3.5',
  pin: 'M9 4h6l-.8 6 3.3 3.500h-11L9.8 10ZM12 13.500V20',
  copy: 'M9 8.500h8.500a1.5 1.5 0 0 1 1.5 1.500v8.500a1.5 1.5 0 0 1-1.5 1.500H9a1.5 1.5 0 0 1-1.5-1.500V10A1.5 1.5 0 0 1 9 8.500ZM5 15.500V5.500A1.5 1.5 0 0 1 6.5 4h9'
} as const

export type LumaIconName = keyof typeof PATHS

export function LumaIcon({ name }: { name: LumaIconName }): React.JSX.Element {
  return (
    <svg className="lm-i" viewBox="0 0 24 24" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  )
}

export type LumaFileKind = 'table' | 'pdf' | 'text' | 'image' | 'other'

const KINDS: readonly (readonly [LumaFileKind, RegExp])[] = [
  ['table', /\.(xlsx?|csv|tsv|ods|numbers)$/i],
  ['pdf', /\.pdf$/i],
  ['image', /\.(png|jpe?g|webp|gif|svg|avif|bmp|heic|tiff?)$/i],
  ['text', /\.(docx?|md|txt|rtf|odt|pptx?|key|pages|html?)$/i]
]

export const lumaFileKind = (path: string): LumaFileKind =>
  KINDS.find(([, pattern]) => pattern.test(path))?.[0] ?? 'other'

const PAPER: Record<LumaFileKind, readonly [string, string]> = {
  table: ['#2f8f63', '#1f6b49'],
  pdf: ['#cf5a57', '#9f3d3b'],
  text: ['#4a80b8', '#335f8c'],
  image: ['#d99a3c', '#a86f1f'],
  other: ['#8b8b86', '#63635f']
}

/** A folded sheet of paper; its color only says what kind of file it is. */
export function LumaFileIcon({ path }: { path: string }): React.JSX.Element {
  const kind = lumaFileKind(path)
  const [paper, corner] = PAPER[kind]
  return (
    <svg className="lm-doc" viewBox="0 0 42 50" aria-hidden>
      <path d="M6 0h22l14 14v30a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6V6a6 6 0 0 1 6-6Z" fill={paper} />
      <path d="M28 0l14 14H32a4 4 0 0 1-4-4Z" fill={corner} />
      {kind === 'table' ? (
        <path d="M9 24h24M9 31h24M9 38h24M19 20v22" stroke="#fff" strokeWidth="2" />
      ) : kind === 'image' ? (
        <>
          <circle cx="15" cy="25" r="3.5" fill="#fff" />
          <path d="m8 42 9-10 6 6 4-4 7 8Z" fill="#fff" />
        </>
      ) : (
        <path d="M10 25h22M10 32h22M10 39h13" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      )}
    </svg>
  )
}
