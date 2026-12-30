import { useEffect, useState } from 'react'
import * as DropdownMenu from 'radix-ui/dropdown-menu'
import { wholeWords } from '../chat/whole-words'
import { LumaIcon } from '../icons'
import { copyWords } from '../open/open-actions'

type At = { x: number; y: number; text: string; what: string }

/** Right-click on words copies them: what is selected, else the whole message. Boxes keep the system's own menu. */
export function LumaTextMenu(): React.JSX.Element | null {
  const [at, setAt] = useState<At | null>(null)
  useEffect(() => {
    const onMenu = (event: MouseEvent): void => {
      const target = event.target instanceof Element ? event.target : null
      if (
        event.defaultPrevented ||
        !target?.closest('.lm-app') ||
        target.closest('input, textarea, [contenteditable="true"], .lm-terminal, webview')
      ) {
        return
      }
      const picked = getSelection()?.toString().trim() ?? ''
      const words = target.closest('.lm-me, .lm-words')
      const said = words ? wholeWords(words.closest('.lm-b') ?? words) : ''
      const text = picked || said
      if (text) {
        event.preventDefault()
        setAt({ x: event.clientX, y: event.clientY, text, what: picked ? '复制' : '复制消息' })
      }
    }
    document.addEventListener('contextmenu', onMenu)
    return () => document.removeEventListener('contextmenu', onMenu)
  }, [])
  return at ? (
    <DropdownMenu.Root open modal={false} onOpenChange={(open) => (open ? undefined : setAt(null))}>
      <DropdownMenu.Trigger asChild>
        <span
          aria-hidden
          style={{ position: 'fixed', left: at.x, top: at.y, width: 0, height: 0 }}
        />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="lm-menu" align="start" collisionPadding={12}>
          <DropdownMenu.Item onSelect={() => copyWords(at.text)}>
            <LumaIcon name="copy" />
            {at.what}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  ) : null
}
