import { ipcRenderer } from 'electron'
import { OPENING_CHANNELS } from '../../shared/luma/opening'
import type { PreloadApi } from '../api-types'

export const lumaOpeningApi = {
  play: (again, dark) => ipcRenderer.invoke(OPENING_CHANNELS.play, again === true, dark === true),
  land: (page) => ipcRenderer.invoke(OPENING_CHANNELS.land, page),
  stop: () => ipcRenderer.invoke(OPENING_CHANNELS.stop),
  first: () => ipcRenderer.invoke(OPENING_CHANNELS.first),
  grow: () => ipcRenderer.invoke(OPENING_CHANNELS.grow)
} satisfies PreloadApi['lumaOpening']
