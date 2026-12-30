import { LumaIcon, type LumaIconName } from '../icons'

type Item = {
  label: string
  icon: LumaIconName
  on?: boolean
  fresh?: boolean
  waiting?: number
  onPick: () => void
}

export function LumaRail({
  top,
  foot,
  children
}: {
  top: readonly Item[]
  foot: readonly Item[]
  children?: React.ReactNode
}) {
  const button = ({ label, icon, on, fresh, waiting, onPick }: Item): React.JSX.Element => (
    <button
      key={label}
      type="button"
      className="lm-nav-item"
      data-me={icon === 'user' ? '' : undefined}
      aria-label={waiting ? `${label}，${waiting} 项待处理` : fresh ? `${label}，有新消息` : label}
      aria-current={on ? 'page' : undefined}
      data-tip={label}
      onClick={onPick}
    >
      {icon === 'user' ? <b>我</b> : <LumaIcon name={icon} />}
      {waiting ? <em>{waiting}</em> : fresh && !on ? <i /> : null}
    </button>
  )
  return (
    <nav className="lm-nav lm-drag" aria-label="功能">
      {top.map(button)}
      <span />
      {foot.map(button)}
      {children}
    </nav>
  )
}
