import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { LumaFace } from '../../../../shared/luma/faces'
import { CUB_FACES, CUB_ORDER, CUBS, cubOf, type CubId } from '../cub/cub-shapes'
import type { LumaPic } from '../cub/use-faces'
import { LumaIcon } from '../icons'
import { calm } from '../state/look'
import type { FaceChoice } from './bot-draft'
import { LumaPicture } from './LumaAvatar'
import { cubMaterials, setCubMaterial, useCubMaterial, cubExpressions, useCubExpression, setCubExpression, useCubColor, setCubColor } from '../cub/BloubCub'
import { SavedMark } from './SavedMark'

const drawn = (id: CubId): FaceChoice => ({ pic: { kind: 'face', face: CUB_FACES[id] } })
/** Starter Bots (全能王/运维) use shark and frog; new Bots pick from the other 8 first. */
const NEW_ORDER: readonly CubId[] = [...CUB_ORDER.filter(id=>id!=='frog'),'frog']

const SQUISH_KEYFRAMES: Keyframe[] = [
  { transform: 'scale(1, 1)', offset: 0 },
  { transform: 'scale(1.14, 0.84) translateY(4px)', offset: 0.18 },
  { transform: 'scale(0.94, 1.08) translateY(-4px)', offset: 0.44 },
  { transform: 'scale(1.04, 0.97) translateY(1px)', offset: 0.68 },
  { transform: 'scale(0.99, 1.01)', offset: 0.86 },
  { transform: 'scale(1, 1)', offset: 1 }
]

const SWAP_KEYFRAMES: Keyframe[] = [
  { transform: 'scale(0.84)', opacity: 0.55 },
  { transform: 'scale(1)', opacity: 1 }
]

const picKeyOf = (pic: LumaPic): string =>
  !pic ? '' : pic.kind === 'image' ? `img:${pic.src}` : `cub:${cubOf(pic.face)}`

/** Its picture, large: hover glances & lifts, click pokes (0.56s squish & bounce), pencil opens the 10-monster picker with a sliding selection ring. */
export function BotFace({
  own,
  used,
  choice,
  open: startOpen,
  size = 148,
  compact = false,
  savedSeq,
  onChoose,
  onWrong
}: {
  /** The picture it has; null for a new Bot. */
  own: LumaPic
  used: readonly LumaFace[]
  choice: FaceChoice | null
  open: boolean
  size?: number
  compact?: boolean
  savedSeq?: number | undefined
  onChoose: (choice: FaceChoice | null) => void
  onWrong: (words: string) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(startOpen)
  const [defaultChoice] = useState(() => firstFree(used))
  const [uploaded, setUploaded] = useState<FaceChoice | null>(choice?.blob ? choice : null)
  const file = useRef<HTMLInputElement>(null)
  const stageRef = useRef<HTMLSpanElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const animRef = useRef<Animation | null>(null)
  const ringReadyRef = useRef(false)
  const [ring, setRing] = useState<{ x: number; y: number; w: number; h: number; animate: boolean } | null>(null)

  const chosen = choice ?? (own ? null : defaultChoice)
  const activePic = chosen?.pic ?? own
  const activeCub = activePic?.kind === 'face' ? cubOf(activePic.face) : null
  const avatarMaterial = useCubMaterial(activeCub ?? 'cloud')
  const avatarColor = useCubColor(activeCub ?? 'cloud')
  const avatarExpression = useCubExpression(activeCub ?? 'cloud')
  const activePicKey = picKeyOf(activePic)
  const prevPicKeyRef = useRef(activePicKey)

  const playStageAnim = (keyframes: Keyframe[], duration: number, easing: string): void => {
    const el = stageRef.current
    if (!el || calm() || typeof el.animate !== 'function') {
      return
    }
    animRef.current?.cancel()
    animRef.current = el.animate(keyframes, { duration, easing })
  }

  const poke = (): void => {
    playStageAnim(SQUISH_KEYFRAMES, 560, 'cubic-bezier(0.22, 1, 0.36, 1)')
  }

  // Spring-pop the large monster whenever the user picks a different face.
  useEffect(() => {
    if (prevPicKeyRef.current && prevPicKeyRef.current !== activePicKey) {
      playStageAnim(SWAP_KEYFRAMES, 420, 'cubic-bezier(0.34, 1.56, 0.64, 1)')
    }
    prevPicKeyRef.current = activePicKey
  }, [activePicKey])

  useEffect(() => () => animRef.current?.cancel(), [])

  // Position the sliding selection frame over the currently checked tile inside .lm-bot-faces.
  useLayoutEffect(() => {
    if (!open) {
      ringReadyRef.current = false
      setRing(null)
      return
    }
    const grid = gridRef.current
    if (!grid) {
      return
    }
    const checked = grid.querySelector<HTMLElement>('button[role="radio"][aria-checked="true"]')
    if (!checked) {
      setRing(null)
      return
    }
    const next = {
      x: checked.offsetLeft,
      y: checked.offsetTop,
      w: checked.offsetWidth,
      h: checked.offsetHeight,
      animate: ringReadyRef.current && !calm()
    }
    ringReadyRef.current = true
    setRing(next)
  }, [open, activePicKey, uploaded, own])

  const upload = (blob: File | undefined): void => {
    if (!blob) {
      return
    }
    if (!blob.type.startsWith('image/')) {
      onWrong('文件不是图片，请选择图片文件。')
      return
    }
    const next: FaceChoice = { pic: { kind: 'image', src: URL.createObjectURL(blob) }, blob }
    onWrong('')
    setUploaded(next)
    onChoose(next)
  }

  const tileSize = compact ? 38 : 44
  return (
    <>
      <div className={`lm-bot-face${compact ? ' lm-bot-face-sm' : ''}`}>
        <button
          type="button"
          className="lm-bot-face-poke"
          aria-label="预览头像动画"
          onClick={poke}
        >
          <span ref={stageRef} className="lm-bot-face-stage">
            <LumaPicture pic={activePic} size={size} follow />
          </span>
        </button>
        <button
          type="button"
          className="lm-bot-face-pen"
          aria-expanded={open}
          aria-label="更换形象"
          title="更换形象"
          onClick={() => setOpen((was) => !was)}
        >
          <LumaIcon name="pen" />
        </button>
        <SavedMark seq={savedSeq} className="lm-saved-face" />
      </div>
      {open && activeCub ? (
        <div style={{display:'flex',flexWrap:'wrap',justifyContent:'center',gap:5,margin:'8px 0'}} aria-label="头像材质">
          {cubMaterials.map(([key,label]) => <button key={key} type="button" className="lm-pill" aria-pressed={avatarMaterial===key} style={{opacity:avatarMaterial===key?1:.6}} onClick={()=>setCubMaterial(activeCub,key)}>{label}</button>)}
        </div>
      ) : null}
      {open && activeCub ? (
        <div style={{display:'flex',justifyContent:'center',alignItems:'center',gap:12,margin:'6px 0'}}>
          <label>颜色 <input aria-label="头像颜色" type="color" value={avatarColor} onChange={e=>setCubColor(activeCub,e.target.value)}/></label>
          <label>表情 <select aria-label="头像表情" value={avatarExpression} onChange={e=>{const choice=cubExpressions.find(([key])=>key===e.target.value);if(choice)setCubExpression(activeCub,choice[0])}}>{cubExpressions.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        </div>
      ) : null}
      {open ? (
        <div
          ref={gridRef}
          className={`lm-bot-faces${compact ? ' lm-bot-faces-sm' : ''}`}
          role="radiogroup"
          aria-label="选择形象"
        >
          {ring ? (
            <span
              className="lm-face-ring"
              aria-hidden
              data-slide={ring.animate ? '' : undefined}
              style={{
                width: `${ring.w}px`,
                height: `${ring.h}px`,
                transform: `translate3d(${ring.x}px, ${ring.y}px, 0)`
              }}
            />
          ) : null}
          {own?.kind === 'image' ? (
            <button
              type="button"
              role="radio"
              aria-checked={chosen === null}
              aria-label="当前头像"
              onClick={() => onChoose(null)}
            >
              <LumaPicture pic={own} size={tileSize} still />
            </button>
          ) : null}
          {uploaded ? (
            <button
              type="button"
              role="radio"
              aria-checked={chosen === uploaded}
              aria-label="新上传的图片"
              onClick={() => onChoose(uploaded)}
            >
              <LumaPicture pic={uploaded.pic} size={tileSize} still />
            </button>
          ) : null}
          {CUB_ORDER.map((id) => {
            const on = activeCub === id
            const sameAsOwn = own?.kind === 'face' && cubOf(own.face) === id
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={CUBS[id].name}
                title={CUBS[id].name}
                onClick={() => onChoose(sameAsOwn ? null : drawn(id))}
              >
                <LumaPicture pic={{ kind: 'face', face: CUB_FACES[id] }} size={tileSize} still />
              </button>
            )
          })}
          <button
            type="button"
            data-up=""
            aria-label="上传图片"
            title="上传图片"
            onClick={() => file.current?.click()}
          >
            <LumaIcon name="upload" />
          </button>
          <input
            ref={file}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              upload(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </div>
      ) : null}
    </>
  )
}

/** The picture a new Bot gets when nobody picked one is the least-used monster among the 10. */
export const firstFree = (used: readonly LumaFace[]): FaceChoice => {
  const counts = new Map<CubId, number>()
  for (const face of used) {
    const id = cubOf(face)
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const [best] = NEW_ORDER.toSorted((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0))
  return drawn(best ?? 'oneeye')
}
