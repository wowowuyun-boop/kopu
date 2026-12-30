import { RecoverableRenderErrorBoundary } from '@/components/error-boundaries/RecoverableRenderErrorBoundary'
import { LumaIcon } from '../icons'
import { LumaNavButton } from '../shell/LumaNav'
import { showLumaPage, type LumaSettingsTab } from '../state/view'
import { LogPage } from './Diagnostics'
import { AboutPage } from './AboutPage'
import { LookPage } from './LookPage'
import { PermissionPage } from './PermissionPage'

export function LumaSettings({ tab }: { tab: LumaSettingsTab }): React.JSX.Element {
  const isSub = tab !== 'look'
  return (
    <div className="lm-stage">
      <main className="lm-main">
        <div className="lm-main-top lm-drag" />
        <div className="lm-page">
          <section
            key={isSub ? tab : 'root'}
            className="lm-sheet lm-set-sheet"
            data-sub={isSub ? '' : undefined}
          >
            <RecoverableRenderErrorBoundary
              boundaryId="luma.settings"
              surface="page"
              resetKey={tab}
              title="页面加载失败"
              description="请重试。"
            >
              {isSub ? (
                <>
                  <div className="lm-set-head">
                    <LumaNavButton />
                    <button
                      type="button"
                      className="lm-set-back"
                      onClick={() => showLumaPage({ kind: 'settings', tab: 'look' })}
                    >
                      <LumaIcon name="left" />
                      <span>设置</span>
                    </button>
                  </div>
                  {tab === 'logs' ? <LogPage /> : tab === 'permission' ? <PermissionPage /> : <AboutPage />}
                </>
              ) : (
                <>
                  <div className="lm-set-head">
                    <LumaNavButton />
                    <h2 className="lm-set-title">设置</h2>
                  </div>
                  <LookPage />
                </>
              )}
            </RecoverableRenderErrorBoundary>
          </section>
        </div>
      </main>
    </div>
  )
}
