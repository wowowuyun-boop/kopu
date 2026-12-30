import { LumaPicture } from '../bots/LumaAvatar'
import type { CubMood } from './LumaCub'
import type { LumaPic } from './use-faces'

export function CubEyes({pic,mood='think'}:{pic:LumaPic;mood?:CubMood}):React.JSX.Element|null{return pic?<LumaPicture pic={pic} size={26} mood={mood} flat/>:null}
