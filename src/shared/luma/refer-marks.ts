// How a Bot offers to open or make another one: a last line of its reply, which the interface draws as a button.
// Plain text, so any model can write it without a tool call. 转给 has no button now and no rule asks for it; old chats
// and models with the habit still write it, so it is still taken out.
export type ReferMarks = {
  /** The reply without the marks. */
  text: string
  /** Bots the question belongs to, by name. */
  to: string[]
  /** A Bot that does not exist yet, by the name proposed for it. */
  make: string | null
  /** Bots just made or changed, to go and see. */
  open: string[]
}

const MARK = /[ \t]*\[\[\s*(转给|新建|打开)\s*[:：]\s*([^\]\n]{1,40}?)\s*\]\][ \t]*/g
/** A reply this short that never names the Bot, as "在，你说。", is a greeting with a button left on by habit. */
const GREETING = 20
/** A mark still arriving at the end of a streamed reply. */
const HALF = /\n?[ \t]*\[(?:\[[^\]\n]{0,44}\]?)?$/

export function readReferMarks(text: string): ReferMarks {
  const to: string[] = []
  const open: string[] = []
  let make: string | null = null
  const plain = text.replace(MARK, (_all, what: string, name: string) => {
    if (what === '新建') {
      make ??= name
    } else {
      const names = what === '打开' ? open : to
      if (!names.includes(name)) {
        names.push(name)
      }
    }
    return ''
  })
  const shown = plain === text ? text.replace(HALF, '') : plain.replace(HALF, '').trim()
  const named = to.filter((name) => !shown || shown.length > GREETING || shown.includes(name))
  return { text: shown, to: named, make, open }
}

/** 「这归『行程』管，去找它说就行」, as the rules have it (luma-rules.ts); models also say 「这是『行程』的活」. */
const POINTS = /(?:归|是)\s*[「『"“]([^」』"”\n]{1,20})[」』"”]\s*(?:管|的活|的事)[，,。\s]*(?:你)?(?:可以)?(?:直接)?去?(?:找|跟|问)它/g

/** The Bots a reply leaves something to, whether by its words or by the old mark. */
export function pointedTo(reply: string): string[] {
  const { text, to } = readReferMarks(reply)
  return [...new Set([...to, ...[...text.matchAll(POINTS)].map((match) => match[1]!.trim())])]
}
