// 左栏那一句预览。后台给的是压平的一行字，代码的样子已经没了，这里认出来，换成一句人话。
const LANGS =
  'python|py|javascript|js|jsx|typescript|ts|tsx|html|css|scss|json|bash|sh|shell|powershell|ps1|cmd|bat|sql|java|kotlin|swift|cpp|csharp|cs|c|go|rust|php|ruby|yaml|yml|xml|toml|ini|lua|vba|vue|dockerfile|diff'
const NAMED = new RegExp(`(?:^|[\\s：:。！，,])(?:${LANGS})\\s+(?=[^\\s\\u4e00-\\u9fff])`, 'gi')
/** Begins as only code does. */
const OPENS =
  /^(?:import\s+[\w{*"']|from\s+\S+\s+import\b|def\s+\w+\(|(?:const|let|var)\s+[\w{[]+.*=|(?:async\s+)?function\b.*\(|class\s+\w+.*[:{]|#include\b|#!\/|<!doctype\b|<(?:html|div|script|style|svg|head|body)\b|select\s.+\sfrom\s|[{[]\s*"|@echo\b)/i
/** Commands have few marks of their own, so their fence's name in front is enough. */
const COMMANDS = /^(?:bash|sh|shell|powershell|ps1|cmd|bat)\s+[^\s\u4e00-\u9fff]/
/** Marks that ordinary sentences hardly have. */
const MARKS = /[{};]|\w\(|\)\s*:|=>|==|\s=\s|<\/?\w+|^(?:#|\/\/|--|\$)\s?|\bimport\b|\s--?\w/g
const LOOK_AT = 160

const isCode = (text: string): boolean => OPENS.test(text) || (text.slice(0, LOOK_AT).match(MARKS)?.length ?? 0) >= 2

/** The line as it is; words before a piece of code stand for it, and code alone is only named. */
export function listWords(line: string): string {
  const text = line.trim()
  if (OPENS.test(text) || COMMANDS.test(text)) {
    return '已发送代码'
  }
  for (const { index, 0: name } of text.matchAll(NAMED)) {
    if (isCode(text.slice(index + name.length))) {
      const before = text.slice(0, index).trim()
      return before.length > 1 ? before.replace(/[：:，,]$/, '') : '已发送代码'
    }
  }
  return line
}
