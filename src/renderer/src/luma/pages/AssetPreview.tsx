// 点开一个资产：大一点的样子，和能对它做的事。程序只给「打开所在文件夹」。
import { useEffect, useRef, useState } from 'react'
import type { LumaMadeFile } from '../../../../shared/luma/views'
import type { Bot } from '../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { openLumaBot, openLumaChat } from '../bots/bot-actions'
import { chatDay } from '../chat/failure-words'
import { LumaIcon } from '../icons'
import { lumaFileRuns, lumaPreview } from '../open/file-kinds'
import { useFileMenu } from '../open/file-menu'
import { sizeWords } from '../open/files/size-words'
import { fileThere, openFolderOf, openLumaFile, placeOf, type LumaPlace } from '../open/open-actions'
import { LumaMenuButton } from '../shell/LumaMenu'
import { setLumaJump } from '../state/jump'
import { AssetThumb } from './AssetThumb'

export const placeFor = (maker: Bot | undefined): LumaPlace =>
  placeOf(maker ?? { hostId: LOCAL_EXECUTION_HOST_ID, folderWorkspaceId: '' })

/** What the owner would do with it: a program is only shown where it is. */
const opensFolder = (path: string): boolean => lumaFileRuns(path) && lumaPreview(path) === null

export function AssetPreview({
  file,
  maker,
  current,
  onClose
}: {
  file: LumaMadeFile
  maker: Bot | undefined
  current: Bot | null
  onClose: () => void
}): React.JSX.Element {
  const close = useRef<HTMLButtonElement>(null)
  const [gone, setGone] = useState(!file.exists)
  useEffect(() => {
    close.current?.focus()
    // Before the window's own Esc, which would leave the page.
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !document.querySelector('.lm-menu')) {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const menu = useFileMenu(file.path, placeFor(maker))
  const folder = opensFolder(file.path)
  const open = async (): Promise<void> => {
    const beside = maker ?? current
    if (!(await fileThere(file.path))) {
      setGone(true)
    } else if (folder || !beside) {
      await openFolderOf(file.path, placeFor(maker).hostId)
    } else {
      openLumaBot(beside)
      openLumaFile(placeOf(beside), file.path)
    }
  }
  const back = (): void => {
    if (maker && file.sessionId) {
      setLumaJump({ sessionId: file.sessionId, at: file.at })
      openLumaChat(maker, file.sessionId)
    }
  }
  return (
    <aside className="lm-drawer" aria-label={file.name}>
      <button
        ref={close}
        type="button"
        className="lm-round"
        aria-label="关闭"
        title="关闭（Esc）"
        onClick={onClose}
      >
        <LumaIcon name="close" />
      </button>
      <h2>{file.name}</h2>
      <AssetThumb file={file} large />
      <p>
        {gone
          ? '未找到文件，请检查文件是否已移动或删除。'
          : [
              `${maker?.name ?? '已删除的 Bot'}生成`,
              chatDay(file.at),
              file.size === null ? null : sizeWords(file.size)
            ]
              .filter(Boolean)
              .join('，')}
      </p>
      <div className="lm-two">
        {gone ? null : (
          <button type="button" className="lm-big" data-yes="" onClick={() => void open()}>
            {folder ? '打开所在文件夹' : '打开'}
          </button>
        )}
        {maker && file.sessionId ? (
          <button type="button" className="lm-big" onClick={back}>
            查看原对话
          </button>
        ) : null}
        {gone ? null : (
          <LumaMenuButton label={`${file.name}：更多`} items={menu} />
        )}
      </div>
    </aside>
  )
}
