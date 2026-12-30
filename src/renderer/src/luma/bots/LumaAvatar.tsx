import type { CubMood } from '../cub/LumaCub'
import { BloubCub } from '../cub/BloubCub'
import { useLumaPic, type AvatarBot, type LumaPic } from '../cub/use-faces'

type Look = {
  size: number
  mood?: CubMood
  /** Never moves, as in a grid to pick from. */
  still?: boolean
  /** Its eyes turn a little toward a mouse nearby, as in the list. */
  follow?: boolean
  flat?: boolean
}

/** The owner's own picture as it is, round; any other Bot is one of the five characters. */
export function LumaPicture({ pic, size, mood, still, follow, flat }: { pic: LumaPic } & Look): React.JSX.Element {
  const style: React.CSSProperties & Record<'--s', string> = { '--s': `${size}px` }
  return (
    <span className="lm-av" style={style}>
      {pic?.kind === 'image' ? (
        <img src={pic.src} alt="" draggable={false} />
      ) : pic ? (
        <BloubCub face={pic.face} size={size} mood={mood} still={still} follow={follow} flat={flat} />
      ) : null}
    </span>
  )
}

export function LumaAvatar({ bot, ...look }: { bot: AvatarBot } & Look): React.JSX.Element {
  return <LumaPicture pic={useLumaPic(bot)} {...look} />
}
