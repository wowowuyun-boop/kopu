import { useState } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { usePicksNetwork } from '../state/edition'
import { showLumaPage } from '../state/view'

export function LumaUpdate({ sidebar = false }: { sidebar?: boolean }): React.JSX.Element | null {
  const status = useAppStoreKey('updateStatus')
  const [busy, setBusy] = useState(false)
  const [later, setLater] = useState(false)
  if (!usePicksNetwork() || !status) return null
  const downloaded = status.state === 'downloaded'
  if (sidebar && (later || status.state === 'error')) return null
  const label = status.state === 'available' ? '发现新版本，点击更新'
    : status.state === 'downloading' ? `正在下载 ${status.percent}%`
    : downloaded ? status.installing ? '正在准备安装…'
      : busy || status.automaticInstallHeld ? 'Bot 完成任务后，点击安装' : '已下载，现在重启安装？'
    : status.state === 'error' ? '更新失败，点击重试'
    : !sidebar && status.state === 'not-available' ? '已是最新版本，点击重新检查'
    : !sidebar && status.state === 'checking' ? '正在检查更新…' : null
  if (!label) return null
  const act = async (): Promise<void> => {
    if (status.state === 'available') await window.api.updater.download()
    else if (downloaded) {
      const answer = await window.api.updater.quitAndInstall()
      setBusy(!answer.accepted)
    } else await window.api.updater.check()
  }
  return (
    <div className="lm-update" data-side={sidebar ? '' : undefined}>
      <button
        type="button"
        disabled={status.state === 'checking' || status.state === 'downloading' || (downloaded && status.installing)}
        onClick={() => void act()}
        title={'version' in status ? status.version : undefined}
      >{label}</button>
      {downloaded && !status.installing && sidebar ? (
        <button type="button" onClick={() => setLater(true)}>稍后</button>
      ) : null}
      {downloaded && !sidebar && !status.installing ? (
        <button type="button" onClick={() => showLumaPage({ kind: 'settings', tab: 'look' })}>稍后</button>
      ) : null}
    </div>
  )
}
