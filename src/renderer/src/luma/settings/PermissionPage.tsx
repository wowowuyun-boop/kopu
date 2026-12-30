import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { MODE_WORDS } from '../bots/mode-words'

export function PermissionPage(): React.JSX.Element {
  const settings = useAppStoreKey('settings')
  const now =
    (settings?.agentPermissionDefault ?? settings?.nativeChatPermissionMode) === 'full-access'
      ? 'full-access'
      : 'ask'
  return (
    <>
      <h2>权限</h2>
      <p>Bot 执行操作前的确认方式</p>
      <div className="lm-set-rows" role="radiogroup" aria-label="权限" style={{ marginTop: 22 }}>
        {(['ask', 'full-access'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            className="lm-set-row"
            role="radio"
            aria-checked={now === mode}
            onClick={() =>
              void appStoreActions.updateSettings({
                agentPermissionDefault: mode,
                nativeChatPermissionMode: mode
              })
            }
          >
            <span className="lm-radio" />
            <span>
              <b>{MODE_WORDS[mode][0]}</b>
              <small>{MODE_WORDS[mode][1]}</small>
            </span>
          </button>
        ))}
      </div>
      <h3>单独设置 Bot</h3>
      <p>点击对话顶部的名称，在「权限」中修改。新建对话时生效。</p>
    </>
  )
}
