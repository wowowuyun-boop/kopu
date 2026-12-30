// 小窗口的样子：上半截坐着 Bot，下半截是字和按钮。欢迎页单独放在这里，因为开场的最后一格画的就是它。
import './first-run.css'
import type { ReactNode } from 'react'
import type { FirstPage } from './layout'

export function FirstRunFrame({ page, scene, over, children }: {
  page: FirstPage
  /** 上半截多高，像素。 */
  scene: number
  /** 上半截里的东西。 */
  over?: ReactNode
  children: ReactNode
}): React.JSX.Element {
  return (
    <div className="lm-fr" data-page={page}>
      <div className="lm-fr-scene lm-drag" style={{ height: scene }}>
        {over}
      </div>
      <div className="lm-fr-panel">
        <div className="lm-fr-page" key={page}>
          {children}
        </div>
      </div>
    </div>
  )
}

export function Words({ title, sub }: { title: string; sub: string }): React.JSX.Element {
  return (
    <div>
      <h1 tabIndex={-1}>{title}</h1>
      <p className="lm-fr-sub">{sub}</p>
    </div>
  )
}

export function Hello({ onStart }: { onStart?: () => void }): React.JSX.Element {
  return (
    <>
      <Words title="欢迎使用 Kopu" sub="设置名称并选择 AI，即可开始对话" />
      <div className="lm-fr-body" />
      <button type="button" className="lm-fr-go" onClick={onStart}>
        开始
      </button>
      <span className="lm-fr-small">共三步</span>
    </>
  )
}
