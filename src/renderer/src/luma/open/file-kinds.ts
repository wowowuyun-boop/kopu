import { assetKind } from '../../../../shared/luma/asset-kinds'

/** Files that run when opened are never opened from here; what is written in a script can still be read. */
const RUNS =
  /\.(exe|bat|cmd|com|scr|pif|msi|msix|appx|msc|cpl|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|url|reg|inf|jar|dll|sh|py|pyw|application|gadget)$/i

export const lumaFileRuns = (path: string): boolean => RUNS.test(path.trimEnd().replace(/[. ]+$/, ''))

export type LumaPreview = 'image' | 'pdf' | 'markdown' | 'office' | 'text' | 'page' | 'video' | 'audio' | 'packed'

const PREVIEWS: readonly (readonly [LumaPreview, RegExp])[] = [
  ['image', /\.(png|jpe?g|webp|gif|svg|avif|bmp|ico|heic|heif|tiff?)$/i],
  ['pdf', /\.pdf$/i],
  ['markdown', /\.(md|markdown)$/i],
  ['office', /\.(xlsx|xlsm|xltx|xltm|xls|xlt|csv|tsv|docx|docm|dotx|dotm|pptx|pptm|ppsx|potx)$/i],
  ['page', /\.html?$/i],
  ['video', /\.(mp4|webm|mov|m4v|mkv)$/i],
  ['audio', /\.(mp3|wav|m4a|ogg|oga|opus|flac|aac)$/i],
  ['packed', /\.zip$/i],
  [
    'text',
    /\.(txt|text|log|jsonl?|json5|ya?ml|xml|toml|ini|conf|cfg|env|properties|css|scss|less|ts|tsx|mts|cts|jsx|mjs|cjs|vue|svelte|sql|srt|vtt|ass|lrc|ics|vcf|diff|patch|c|h|cc|cpp|hpp|cs|java|kt|go|rs|rb|php|swift|lua|r|pl|dart|gradle|gitignore|editorconfig)$/i
  ]
]
/** Scripts are words too, as long as nothing starts them. */
const SCRIPTS = /\.(js|py|pyw|sh|ps1|psm1)$/i

/** What the area can show by itself; of the rest it says that it can't. */
export const lumaPreview = (path: string): LumaPreview | null =>
  lumaFileRuns(path) ? (SCRIPTS.test(path) ? 'text' : null) : (PREVIEWS.find(([, pattern]) => pattern.test(path))?.[0] ?? null)

const SOUND = /\.(mp3|wav|m4a|ogg|flac|aac|opus)$/i

/** What can be seen of it before it is opened: a page, a table, a film. Programs, code and sounds are only their icon. */
export function lumaFileLook(path: string): boolean {
  const kind = assetKind(path)
  return kind === 'document' || (kind === 'media' && !SOUND.test(path))
}
