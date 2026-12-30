import { i18n } from '@/i18n/i18n'

const ZH_VERDICTS: Record<string, string> = {
  'Interrupted by user': '已手动停止',
  Interrupted: '已中断',
  Failed: '失败',
  'Couldn’t confirm': '状态待确认'
}

/** The shared verdict line is English; the desktop rows show it in the app's language. */
export function localizedVerdictLine(line: string): string {
  if (!i18n.language?.startsWith('zh')) {
    return line
  }
  return line.startsWith('Failed: ') ? `失败：${line.slice(8)}` : (ZH_VERDICTS[line] ?? line)
}
