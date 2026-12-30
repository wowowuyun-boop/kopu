// Where a Bot works and how far it may go, asked of Lumako itself at each step: the owner's change holds from the
// next one on, and no file an agent could write stands in for their word.
import { connect } from 'node:net'

const WAIT_MS = 1_500

/** `{ level: 'ask' | 'work' | 'all', workspace: string | null }`, or null when Lumako does not answer: then nothing
 *  is open that the owner would have to open. */
export function standingOf(sessionId, port = Number(process.env.LUMA_STANDING)) {
  if (!sessionId || !port) return Promise.resolve(null)
  return new Promise((done) => {
    let text = ''
    const socket = connect({ host: '127.0.0.1', port })
    const end = (value) => {
      socket.destroy()
      done(value)
    }
    socket.setTimeout(WAIT_MS, () => end(null))
    socket.on('error', () => end(null))
    socket.on('data', (part) => (text += part))
    socket.on('end', () => {
      try {
        end(JSON.parse(text))
      } catch {
        end(null)
      }
    })
    socket.write(`${sessionId}\n`)
  })
}
