// 自动保存成功后的轻小勾：只在真正存成功时出现，约 1.2 秒后淡掉，绝对定位不推动布局。
import { LumaIcon } from '../icons'

export function SavedMark({
  seq,
  className = ''
}: {
  seq?: number | undefined
  className?: string
}): React.JSX.Element | null {
  if (!seq) {
    return null
  }
  return (
    <span
      key={seq}
      className={`lm-saved-mark${className ? ` ${className}` : ''}`}
      role="status"
      aria-label="已保存"
    >
      <LumaIcon name="check" />
    </span>
  )
}
