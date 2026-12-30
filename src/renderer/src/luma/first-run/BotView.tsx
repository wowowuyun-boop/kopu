// 小窗口里那只会动的 Bot。显卡画不了的电脑上换成一张不动的小图，别的照旧。
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { frogLaugh, mount, options, type BotGesture, type BotLook, type BotPlay, type MountedBot } from './shared-avatar'
import { faceMarkup } from './look'
import { BloubBot } from '@meowsora/bloub-react'
import { calm } from '../state/look'

/** `side`：给了就画这么大，没给就占满外面的格子。 */
export function Face({ look, dark, side }: { look: BotLook; dark: boolean; side?: number }): React.JSX.Element {
  const { box, inside } = faceMarkup(look, dark)
  // oxlint-disable-next-line react/no-danger -- nothing in it comes from anywhere but look.ts.
  return <svg viewBox={box} width={side} height={side} aria-hidden dangerouslySetInnerHTML={{ __html: inside }} />
}

export function ShapeFace({ look, dark, selected }: { look: BotLook; dark: boolean; selected: boolean }): React.JSX.Element {
  const [hover, setHover] = useState(false)
  const [failed, setFailed] = useState(false)
  const live = (hover || selected) && !calm() && !failed
  return <span className="lm-fr-shape-preview" onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)} aria-hidden>
    {live ? <BloubBot {...options({ ...look, finish: 'flat' }, { dark, size: 28 })} onRenderStatus={s => { if (s === 'error' || s === 'unavailable' || s === 'lost') setFailed(true) }} onMaterialError={() => setFailed(true)} /> : <Face look={look} dark={dark} />}
  </span>
}

export type BotHands = { act: (gesture: BotGesture | 'laugh') => void }

export function BotView({ look, play, size, sink, hands }: {
  look: BotLook
  play: BotPlay
  size: number
  /** 往沿下面沉多少。 */
  sink: number
  hands: Ref<BotHands>
}): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const bot = useRef<MountedBot | null>(null)
  const [flat, setFlat] = useState(false)
  // 画出来了，或者确定画不了、小图已经顶上：开场看这个才放手（welcome/opening-handoff.ts）
  const [drawn, setDrawn] = useState(false)
  const { state, mood, dark, paused } = play
  const given = useRef({ look, play: { ...play, size } })
  given.current = { look, play: { ...play, size } }
  const status = useRef<(status: string) => void>(() => {})

  useEffect(() => {
    const onRenderStatus = (status: string): void => {
      if (status === 'unavailable' || status === 'error') {
        setFlat(true)
      }
      setDrawn(true)
    }
    status.current = onRenderStatus
    try {
      const { look: first, play: now } = given.current
      bot.current = mount(canvas.current!, first, now)
      bot.current.update({ ...options(first, now), onRenderStatus })
    } catch {
      onRenderStatus('error')
    }
    return () => {
      bot.current?.destroy()
      bot.current = null
    }
  }, [])
  useEffect(() => {
    try {
      bot.current?.update({ ...options(look, { state, mood, dark, paused, size }), onRenderStatus: status.current })
    } catch {
      setFlat(true)
    }
  }, [look, state, mood, dark, paused, size])
  useImperativeHandle(hands, () => ({
    act: (gesture) => {
      if (gesture !== 'laugh' || given.current.look.shape === 'frog') {
        bot.current?.play(gesture === 'laugh' ? frogLaugh : gesture)
      }
    }
  }), [])
  return (
    <div className="lm-fr-bot" style={{ width: size, height: size, bottom: -sink }} {...(drawn ? { 'data-welcome-bot': '' } : {})}>
      <canvas ref={canvas} hidden={flat} aria-hidden />
      {flat ? <Face look={look} dark={dark === true} side={size} /> : null}
    </div>
  )
}
