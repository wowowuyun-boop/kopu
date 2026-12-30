import { RecoverableRenderErrorBoundary } from '@/components/error-boundaries/RecoverableRenderErrorBoundary'
import type { Bot } from '../../../../shared/bot-types'
import { LumaIcon } from '../icons'
import { LumaNavButton } from '../shell/LumaNav'

export type LumaPageProps = { bots: readonly Bot[]; current: Bot | null }

/** A place of the function bar's own: its name on top, its content on the white sheet. */
export function LumaPageFrame({
  title,
  onBack,
  tools,
  top,
  over,
  wide,
  children
}: {
  title: string
  /** One step inside the page: its name leads back out. */
  onBack?: (() => void) | undefined
  /** At the name's other end. */
  tools?: React.ReactNode
  /** Stays in place while the rest scrolls. */
  top?: React.ReactNode
  /** Lies over the right of the page. */
  over?: React.ReactNode
  /** Uses all the room there is, as a grid does. */
  wide?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="lm-stage">
      <main className="lm-main">
        <header className="lm-page-head lm-drag">
          <LumaNavButton />
          {onBack ? (
            <button type="button" className="lm-set-back lm-page-back" onClick={onBack}>
              <LumaIcon name="left" />
              {title}
            </button>
          ) : (
            <h1>{title}</h1>
          )}
          {tools}
        </header>
        {top}
        <div className="lm-page">
          <section className="lm-sheet" data-wide={wide ? '' : undefined}>
            <RecoverableRenderErrorBoundary
              boundaryId="luma.page"
              surface="page"
              resetKey={title}
              title="页面加载失败"
              description="请重试，对话不受影响。"
            >
              {children}
            </RecoverableRenderErrorBoundary>
          </section>
        </div>
        {over}
      </main>
    </div>
  )
}
