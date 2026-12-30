/** All the words of a message as they read, what is folded away included and the buttons in it left out. */
export function wholeWords(message: Element): string {
  // luma.css unfolds and hides by this mark; reading the text lays it out at once, so nothing is seen of it.
  message.setAttribute('data-copying', '')
  try {
    const parts = message.matches('.lm-me, .lm-words') ? [message] : [...message.querySelectorAll('.lm-words')]
    return parts.map((part) => (part as HTMLElement).innerText.trim()).join('\n\n')
  } finally {
    message.removeAttribute('data-copying')
  }
}
