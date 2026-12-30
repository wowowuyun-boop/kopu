// 开场窗口能用的只有这几句话，别的一概没有。
import type { IpcRenderer } from 'electron'
import { OPENING_CHANNELS, type OpeningSaid, type OpeningStage, type OpeningTarget } from '../shared/luma/opening'

// Raw require keeps the sandboxed preload standalone in the CJS build.
const { contextBridge, ipcRenderer }: {
  contextBridge: { exposeInMainWorld: (key: string, api: object) => void }
  ipcRenderer: Pick<IpcRenderer, 'send' | 'once'>
} = require('electron')

const once =
  <T>(channel: string) =>
  (listener: (value: T) => void): void => {
    ipcRenderer.once(channel, (_event, value: T) => listener(value))
  }

contextBridge.exposeInMainWorld('lumaOpening', {
  onStage: once<OpeningStage>(OPENING_CHANNELS.stage),
  onStart: once<void>(OPENING_CHANNELS.start),
  onTarget: once<OpeningTarget>(OPENING_CHANNELS.target),
  onLeave: once<void>(OPENING_CHANNELS.leave),
  say: (what: OpeningSaid) => ipcRenderer.send(OPENING_CHANNELS.said, what)
})
