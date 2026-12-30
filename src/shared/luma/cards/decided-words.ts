// The one line a permission question folds into once it is answered. Shown alike in the chat and under 「今天」.
import type { LumaApprovalWords } from '../approval-words'

export type DecidedHow = 'yes' | 'no' | 'always'

/** What was asked, without the asking. */
const matter = (ask: string): string =>
  ask
    .replace(/[，,]?\s*可以吗[？?]?$/, '')
    .replace(/^是否允许/, '')
    .replace(/？$/, '')
    .replace(/^(?:这件事要|我想|要|想)/, '')
    .trim()

export function decidedLine(words: Pick<LumaApprovalWords, 'ask' | 'yes'>, how: DecidedHow, said = ''): string {
  const what = matter(words.ask)
  if (how === 'no') {
    return said ? `已拒绝${what}，备注：${said}` : `已拒绝${what}`
  }
  return `已允许${what}${how === 'always' ? '，今后自动允许' : (words.yes === '仅允许一次' || words.yes.includes('就这一次')) ? '，仅限本次' : ''}`
}

export const answeredLine = (answers: readonly string[]): string => `已选择：${answers.filter(Boolean).join('；')}`

/** The owner's sentence for a press on a card: only words that were on it, so nothing goes out unseen. */
export function pickedSentence(title: string, picked: string, was?: string): string {
  const about = /[？?！!。：:]$/.test(title) ? title : `${title}：`
  return was === undefined ? `${about}${picked}` : `改一下。${about}换成${picked}，不要${was}了`
}
