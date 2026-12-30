import type { LumaFileTroubleKind } from '../../../../../shared/luma/files/file-trouble'

/** `gone`: not there any more. `failed`: there, but it could not be read just now. `silent`: a film or sound in a way of
 *  writing the window can't play. `program`: it would run. */
export type LumaTrouble = LumaFileTroubleKind | 'gone' | 'failed' | 'silent' | 'program'

/** What to say, and what there is to do: `again` reads once more, `folder` and `other` go outside, on a press. */
export const TROUBLE_WORDS: Record<LumaTrouble, { title: string; words: string; offers: readonly ('again' | 'folder' | 'other')[] }> = {
  gone: { title: '未找到文件', words: '请检查文件是否已移动、重命名或删除。', offers: ['again'] },
  failed: { title: '读取失败', words: '文件可能被其他程序占用，请稍后重试。', offers: ['again', 'folder'] },
  empty: { title: '文件为空', words: '请检查文件内容。', offers: ['folder'] },
  locked: { title: '文件已加密', words: '暂不支持输入密码，请使用其他程序打开。', offers: ['other', 'folder'] },
  broken: { title: '无法读取文件', words: '请检查文件是否损坏、下载完整或扩展名正确。', offers: ['folder', 'other'] },
  huge: { title: '文件过大', words: '无法预览，请使用其他程序打开。', offers: ['other', 'folder'] },
  unknown: { title: '不支持预览此格式', words: '请打开所在文件夹或使用其他程序打开。', offers: ['folder', 'other'] },
  silent: { title: '无法播放文件', words: '不支持此格式，请使用其他播放器。', offers: ['other', 'folder'] },
  program: { title: '程序文件', words: '此处不会运行程序。请在所在文件夹中确认安全后再打开。', offers: ['folder'] }
}
