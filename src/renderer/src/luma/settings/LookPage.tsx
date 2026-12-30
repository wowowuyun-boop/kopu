import { useState } from 'react'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { LumaIcon } from '../icons'
import {
  setBotSwitchFeel,
  setLumaColors,
  setLumaGlide,
  useLumaLook,
  zoomLuma,
  type BotSwitchFeel,
  type LumaColors
} from '../state/look'
import { DARK_READY } from '../state/dark-ready'
import { showLumaPage, toggleLumaFull, useLumaView } from '../state/view'

const COLORS: readonly (readonly [LumaColors, string])[] = [
  ['grey', '浅色'],
  ...(DARK_READY
    ? ([
        ['dark', '深色'],
        ['system', '跟随系统']
      ] as const)
    : [])
]

function pickColors(colors: LumaColors): void {
  setLumaColors(colors)
  // Orca's own parts, and the window before the page is drawn, go by its setting.
  void appStoreActions.updateSettings({ theme: colors === 'dark' || colors === 'system' ? colors : 'light' })
}

const SIZES = [
  { level: -0.5, name: '小' },
  { level: 0, name: '标准' },
  { level: 0.75, name: '大' }
] as const

const FEELS: readonly { id: BotSwitchFeel; name: string }[] = [
  { id: 'crisp', name: '快速' },
  { id: 'soft', name: '标准' },
  { id: 'bouncy', name: '弹性' }
]

const MINI: Record<Exclude<LumaColors, 'system'>, readonly [shell: string, panel: string, text: string, mine: string]> = {
  grey: ['#F3F3F2', '#FFFFFF', '#E3E3E1', '#DCEAFE'],
  dark: ['#1A1B1D', '#242528', '#45474C', '#35506F']
}

function Mini({ look }: { look: keyof typeof MINI }): React.JSX.Element {
  const [shell, panel, text, mine] = MINI[look]
  return (
    <svg viewBox="0 0 213 128" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <rect width="213" height="128" fill={shell} />
      <circle cx="24" cy="28" r="10" fill="#5B9BF0" />
      <circle cx="24" cy="56" r="10" fill="#F5C544" />
      <circle cx="24" cy="84" r="10" fill="#86CF73" />
      <rect x="54" y="8" width="151" height="112" rx="11" fill={panel} />
      <rect x="134" y="24" width="58" height="18" rx="9" fill={mine} />
      <rect x="70" y="54" width="84" height="6" rx="3" fill={text} />
      <rect x="70" y="68" width="60" height="6" rx="3" fill={text} />
    </svg>
  )
}

export function LookPage(): React.JSX.Element {
  const { glide, colors, botSwitchFeel } = useLumaLook()
  const { full } = useLumaView()
  const settings = useAppStoreKey('settings')
  const goesOn = settings?.nativeChatAutoContinueAfterUsageLimit !== false
  const [zoom, setZoom] = useState(() => window.api.ui.getZoomLevel())
  const sizeIndex = Math.max(
    0,
    SIZES.findIndex(
      (entry) =>
        entry === SIZES.toSorted((a, b) => Math.abs(a.level - zoom) - Math.abs(b.level - zoom))[0]
    )
  )
  const feelIndex = Math.max(
    0,
    FEELS.findIndex(({ id }) => id === botSwitchFeel)
  )

  return (
    <>
      <div className="lm-set-label" id="lm-look-color">
        外观
      </div>
      <div className="lm-looks" role="radiogroup" aria-labelledby="lm-look-color">
        {COLORS.map(([id, name]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={colors === id}
            onClick={() => pickColors(id)}
          >
            <i>
              <Mini look={id === 'system' ? 'grey' : id} />
              {id === 'system' ? (
                <span className="lm-half">
                  <Mini look="dark" />
                </span>
              ) : null}
            </i>
            <span>{name}</span>
          </button>
        ))}
      </div>

      <div className="lm-set-inline lm-set-inline-first">
        <span id="lm-look-size">对话字号</span>
        <div
          className="lm-seg-3"
          role="radiogroup"
          aria-labelledby="lm-look-size"
          data-active={sizeIndex}
        >
          <span className="lm-seg-3-thumb" aria-hidden />
          {SIZES.map((entry, idx) => (
            <button
              key={entry.name}
              type="button"
              role="radio"
              aria-checked={idx === sizeIndex}
              onClick={() => {
                zoomLuma(entry.level)
                setZoom(entry.level)
              }}
            >
              {entry.name}
            </button>
          ))}
        </div>
      </div>

      <div className="lm-set-inline">
        <span id="lm-look-feel">切换动画</span>
        <div
          className="lm-seg-3"
          role="radiogroup"
          aria-labelledby="lm-look-feel"
          data-active={feelIndex}
        >
          <span className="lm-seg-3-thumb" aria-hidden />
          {FEELS.map((entry, idx) => (
            <button
              key={entry.id}
              type="button"
              role="radio"
              aria-checked={idx === feelIndex}
              onClick={() => setBotSwitchFeel(entry.id)}
            >
              {entry.name}
            </button>
          ))}
        </div>
      </div>

      <div className="lm-set-label lm-set-label-gap">使用</div>
      <div className="lm-set-card">
        <button
          type="button"
          className="lm-set-card-row"
          role="switch"
          aria-checked={full}
          onClick={toggleLumaFull}
        >
          <span>
            <b>全屏</b>
            <small>按 F11 进入，再按一次或按 Esc 退出</small>
          </span>
          <span className="lm-set-switch" aria-hidden />
        </button>
        <button
          type="button"
          className="lm-set-card-row"
          role="switch"
          aria-checked={glide}
          onClick={() => setLumaGlide(!glide)}
        >
          <span>
            <b>平滑光标</b>
            <small>输入时光标平滑移动</small>
          </span>
          <span className="lm-set-switch" aria-hidden />
        </button>
        <button
          type="button"
          className="lm-set-card-row"
          role="switch"
          aria-checked={goesOn}
          onClick={() =>
            void appStoreActions.updateSettings({
              nativeChatAutoContinueAfterUsageLimit: !goesOn,
              nativeChatAutoContinueAfterUsageLimitDefaultedOn: true
            })
          }
        >
          <span>
            <b>额度恢复后自动继续</b>
            <small>额度用完后暂停，恢复后自动继续，可在对话中取消。删除、发布和付费前仍需确认</small>
          </span>
          <span className="lm-set-switch" aria-hidden />
        </button>
      </div>

      <div className="lm-set-label lm-set-label-gap">其他</div>
      <div className="lm-set-card">
        <button
          type="button"
          className="lm-set-link"
          onClick={() => showLumaPage({ kind: 'settings', tab: 'permission' })}
        >
          <span>权限</span>
          <LumaIcon name="right" />
        </button>
        <button
          type="button"
          className="lm-set-link"
          onClick={() => showLumaPage({ kind: 'settings', tab: 'about' })}
        >
          <span>关于</span>
          <LumaIcon name="right" />
        </button>
        <button type="button" className="lm-set-link" onClick={() => showLumaPage({ kind: 'settings', tab: 'logs' })}>
          <span>日志</span>
          <LumaIcon name="right" />
        </button>
      </div>
    </>
  )
}
