// Why a file can't be shown here. The words for the owner are the window's (open/files/trouble-words.ts).
export type LumaFileTroubleKind =
  /** Nothing in it. */
  | 'empty'
  /** Opens only with a password. */
  | 'locked'
  /** Not what its name says, or damaged. */
  | 'broken'
  /** More than this reads: by its size, or by what it unpacks to. */
  | 'huge'
  /** A kind nobody here reads. */
  | 'unknown'

export class LumaFileTrouble extends Error {
  constructor(readonly kind: LumaFileTroubleKind) {
    super(kind)
  }
}
