// Answers the guards inside the agents (luma/guard/standing.mjs): where this chat's Bot works now, and how far it may
// go. Told to this computer only, and only told: nothing can be set here.
import { createServer } from 'node:net'
import type { Standing } from '../../../luma/guard/guard-core.mjs'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { readyPlaces, standingNow } from './luma-workspace'

const LONGEST = 300
let host: Pick<OrcaRuntimeService, 'bots' | 'requireStore'> | null = null

/** The same answer for checks made in this process. */
export function lumaStanding(sessionId: string): Standing | null {
  try {
    return host && standingNow(host, sessionId)
  } catch (error) {
    console.warn('[luma] what a Bot may do could not be read', error)
    return null
  }
}

export function startStanding(runtime: Pick<OrcaRuntimeService, 'bots' | 'requireStore'>): Promise<number> {
  host = runtime
  void readyPlaces(runtime).catch((error: unknown) => console.warn('[luma] workspaces not read', error))
  const server = createServer((socket) => {
    let text = ''
    socket.setTimeout(5_000, () => socket.destroy())
    socket.on('error', () => socket.destroy())
    socket.on('data', (part) => {
      text += String(part)
      const end = text.indexOf('\n')
      if (end === -1) {
        if (text.length > LONGEST) {
          socket.destroy()
        }
        return
      }
      socket.removeAllListeners('data')
      readyPlaces(runtime).then(
        () => socket.end(JSON.stringify(lumaStanding(text.slice(0, end)))),
        (error: unknown) => {
          console.warn('[luma] a guard got no answer', error)
          socket.destroy()
        }
      )
    })
  })
  server.unref()
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      // Agents started from here on inherit it.
      process.env.LUMA_STANDING = String(port)
      resolve(port)
    })
  })
}
