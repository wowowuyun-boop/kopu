// What a file made for the owner is to them, by its name alone. What nobody knows is a source file.
export const ASSET_KINDS = ['document', 'picture', 'media', 'tool', 'source'] as const
export type AssetKind = (typeof ASSET_KINDS)[number]

const KNOWN: readonly (readonly [AssetKind, RegExp])[] = [
  ['document', /\.(docx?|rtf|odt|pdf|txt|text|md|markdown|xlsx?|csv|tsv|ods|pptx?|odp|epub|pages|numbers|key|ics|srt|vtt)$/i],
  ['picture', /\.(png|jpe?g|webp|gif|svg|avif|bmp|heic|tiff?|ico|psd)$/i],
  ['media', /\.(mp4|webm|mov|m4v|mkv|avi|mp3|wav|m4a|ogg|flac|aac|opus)$/i],
  // Something to double-click, or a page: not the scripts behind it.
  ['tool', /\.(exe|msi|bat|cmd|vbs|hta|lnk|com|html?|mhtml?|xhtml)$/i]
]

export const assetKind = (path: string): AssetKind =>
  // Windows drops trailing dots and spaces, so the name still means the same.
  KNOWN.find(([, pattern]) => pattern.test(path.replace(/[. ]+$/, '')))?.[0] ?? 'source'
