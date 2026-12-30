import { useEffect, useState } from 'react'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { LumaAbout } from '../../../../shared/luma/luma-contract'
import { readLumaAbout } from '../backend/luma-calls'
import { lumaError } from '../bots/bot-actions'
import { LumaUpdate } from './LumaUpdate'
import { KopuMark } from '../shell/KopuMark'
import { showOpening } from '../welcome/opening-handoff'

export function FolderRow({
  name,
  note,
  folder
}: {
  name: string
  note: string
  /** Null until it is known. */
  folder: string | null
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="lm-set-row"
      disabled={folder === null}
      title={folder ?? undefined}
      onClick={() =>
        void window.api.shell.openInFileManager(folder!, LOCAL_EXECUTION_HOST_ID).catch(lumaError)
      }
    >
      <span>
        <b>{name}</b>
        <small>{note}</small>
      </span>
      <em>打开文件夹</em>
    </button>
  )
}

export function AboutPage(): React.JSX.Element {
  const [about, setAbout] = useState<LumaAbout | null>(null)
  useEffect(() => {
    readLumaAbout().then(setAbout, lumaError)
  }, [])
  return (
    <>
      <h2>关于</h2>
      <div className="lm-about-mark">
        <KopuMark />
        <small>{about ? `版本 ${about.version}` : '\u00a0'}</small>
      </div>
      <LumaUpdate />
      <div className="lm-set-rows">
        <button type="button" className="lm-set-row" onClick={() => showOpening(() => {}, true)}>
          <span>
            <b>开场动画</b>
            <small>约八秒，按任意键停止</small>
          </span>
          <em>重播</em>
        </button>
        <FolderRow name="运行记录" note="用于排查问题" folder={about?.logsFolder ?? null} />
      </div>
    </>
  )
}
