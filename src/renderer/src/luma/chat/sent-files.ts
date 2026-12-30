// 主人随消息附上的文件，在原文里是 @"绝对路径"。这里拆开：路径画成文件，剩下的才是话。

/** `@path` or `@"a path"` with a whole Windows path, as the box writes an attachment (formatNativeChatFileReference). */
const FILE = /(^|\s)@(?:"((?:[A-Za-z]:|\\\\)[^"\n]+)"|'((?:[A-Za-z]:|\\\\)[^'\n]+)'|((?:[A-Za-z]:[\\/]|\\\\)\S+))(?=\s|$)/g

export function sentFiles(text: string): { text: string; files: string[] } {
  const files: string[] = []
  const rest = text.replace(FILE, (_all, before: string, double?: string, single?: string, bare?: string) => {
    files.push(double ?? single ?? bare ?? '')
    return before
  })
  return files.length === 0 ? { text, files } : { text: rest.replace(/[ \t]{2,}/g, ' ').replace(/ ?\n ?/g, '\n').trim(), files: [...new Set(files)] }
}
