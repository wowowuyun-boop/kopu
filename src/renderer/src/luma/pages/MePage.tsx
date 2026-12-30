import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import type { LumaBackup } from '../../../../shared/luma/luma-contract'
import { lumaBackups, readLumaAbout } from '../backend/luma-calls'
import { lumaError } from '../bots/bot-actions'
import { clock } from '../chat/failure-words'
import { LumaIcon } from '../icons'
import { FolderRow } from '../settings/AboutPage'
import { sizeWords } from '../open/files/size-words'
import { LumaPageFrame, type LumaPageProps } from './LumaPageFrame'

const SHOWN = 5

const WHY: Record<LumaBackup['reason'], string> = {
  auto: '自动',
  manual: '手动',
  'before-restore': '恢复前自动备份'
}

/** What is the owner's: everything they and their Bots have here, and the copies kept of it. */
export function MePage({ bots }: LumaPageProps): React.JSX.Element {
  const [folder, setFolder] = useState<string | null>(null)
  useEffect(() => {
    readLumaAbout().then(({ dataFolder }) => setFolder(dataFolder), lumaError)
  }, [])
  return (
    <LumaPageFrame title="我">
      <h3>我的数据</h3>
      <div className="lm-set-rows">
        <FolderRow
          name="对话和文件"
          note={`${bots.length} 个 Bot，对话、记忆和文件均保存在本机`}
          folder={folder}
        />
      </div>
      <Backups />
    </LumaPageFrame>
  )
}

function Backups(): React.JSX.Element | null {
  const confirm = useConfirmationDialog()
  const [backups, setBackups] = useState<readonly LumaBackup[] | null>(null)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [all, setAll] = useState(false)
  const read = (): void => {
    lumaBackups.list().then(
      (list) => setBackups(list.toSorted((a, b) => b.at - a.at)),
      () => setMissing(true)
    )
  }
  useEffect(read, [])
  if (missing) {
    return null
  }
  const run = async (): Promise<void> => {
    setBusy(true)
    await lumaBackups.run().then(() => toast.success('已备份'), lumaError)
    setBusy(false)
    read()
  }
  const restore = async (backup: LumaBackup): Promise<void> => {
    const sure = await confirm({
      title: `恢复到${clock(backup.at).replace('今晚', '今天')} 的备份？`,
      description: '下次打开 Kopu 时生效。恢复前会自动备份当前内容，可随时还原。',
      confirmLabel: '下次打开时恢复'
    })
    if (sure) {
      await lumaBackups
        .restore(backup.id)
        .then(() => toast.success('将在下次打开 Kopu 时恢复'), lumaError)
    }
  }
  const shown = all ? (backups ?? []) : (backups ?? []).slice(0, SHOWN)
  return (
    <>
      <h3>备份</h3>
      <p>对话、Bot 及其记忆会自动备份，不含登录信息和密钥。</p>
      <div className="lm-set-rows">
        {shown.map((backup) => (
          <div key={backup.id} className="lm-set-row">
            <span>
              <b>{clock(backup.at).replace('今晚', '今天')}</b>
              <small>
                {WHY[backup.reason]}，{sizeWords(backup.bytes)}
              </small>
            </span>
            <button type="button" className="lm-pill" onClick={() => void restore(backup)}>
              恢复
            </button>
          </div>
        ))}
        {backups && backups.length > shown.length ? (
          <button type="button" className="lm-more" onClick={() => setAll(true)}>
            查看更多 {backups.length - shown.length} 份
            <LumaIcon name="down" />
          </button>
        ) : null}
        <button
          type="button"
          className="lm-note-add"
          disabled={busy || backups === null}
          onClick={() => void run()}
        >
          <LumaIcon name="plus" />
          {busy ? '正在备份…' : '立即备份'}
        </button>
      </div>
    </>
  )
}
