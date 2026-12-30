import type { Store } from '../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

let host: OrcaRuntimeService | null = null
/** The one runtime Luma's own hooks read Bots through; null outside Luma. */
export const lumaRuntime = (): OrcaRuntimeService | null => host
let readStore: () => Store | null = () => null
export const lumaHostStore = (): Store | null => readStore()
export const setLumaRuntime = (runtime: OrcaRuntimeService, store: () => Store | null): void => {
  readStore = store
  host = runtime
}
