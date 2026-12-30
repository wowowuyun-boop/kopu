import { useEffect, useState } from 'react'
import type { StructuredPromptItem } from '../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import type { LumaDecided } from '../../../../../shared/luma/views'
import type { LumaSaid } from '../LumaAsk'

/** Long enough to fold; the line that stays takes its place then, looking the same. */
const FOLDS_MS = 420

/** The question to show: the one waiting, or one just answered (here, or under 「今天」) while it folds into its line. */
export function useLeavingPrompt(
  prompt: StructuredPromptItem | null,
  answered: (LumaSaid & { item: string }) | null,
  decided: readonly LumaDecided[] | null
): { prompt: StructuredPromptItem; said: LumaSaid | null } | null {
  const [last, setLast] = useState<StructuredPromptItem | null>(null)
  const [gone, setGone] = useState<string | null>(null)
  const shown = prompt ?? last
  useEffect(() => {
    if (prompt) {
      setLast(prompt)
    }
  }, [prompt])
  const id = shown?.itemId ?? null
  const said = id === null ? null : answered?.item === id ? answered : (decided?.find(({ item }) => item === id) ?? null)
  const folding = prompt === null && said !== null && gone !== id
  useEffect(() => {
    if (folding) {
      const timer = window.setTimeout(() => setGone(id), FOLDS_MS)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [folding, id])
  // Another question can follow at once; the answered one is a line in the chat by then.
  return shown && (prompt !== null || folding) ? { prompt: shown, said: said ? { line: said.line, yes: said.yes } : null } : null
}
