'use strict'
const { app } = require('electron')
const p = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const env = process.env
const root = env.LUMA_ROOT
const config = p.join(root || '.', 'network.txt')
const PROXY = env.LUMA_PROXY
if (env.LUMA_MODE !== 'public' || !root || env.LUMA_BIN !== p.resolve(__dirname, '..') ||
    env.ORCA_USER_DATA_PATH !== p.join(root, 'profile') || os.homedir() !== p.join(root, 'home') ||
    app.commandLine.getSwitchValue('user-data-dir') !== env.ORCA_USER_DATA_PATH ||
    env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE !== '1') process.exit(78)
// No manual address: leave Chromium sessions and Orca's network policy alone.
const saved = fs.existsSync(config) ? fs.readFileSync(config, 'utf8').trim() : 'system'
const chosen = saved === 'direct' ? 'system' : saved
const usable = (address) => {
  try {
    const port = /^http:\/\/[a-zA-Z0-9.-]+:(\d{1,5})$/.exec(address)?.[1]
    return address === 'system' || (Number(port) > 0 && !!new URL(address))
  } catch {
    return false
  }
}
if ((usable(chosen) ? chosen : 'http://127.0.0.1:1') !== (PROXY || 'system')) process.exit(78)
// The settings ask for it after a change; the launcher sees 79 and opens it again.
let again = false
globalThis.lumakoRestart = () => {
  again = true
  app.quit()
}
app.on('quit', () => {
  if (again) process.exit(79)
})
if (PROXY) {
  const bypass = '<-loopback>;localhost;*.localhost;127.0.0.0/8;[::1]'
  if (!/^http:\/\/[a-zA-Z0-9.-]+:\d{1,5}$/.test(PROXY) ||
      [env.HTTP_PROXY, env.HTTPS_PROXY, env.ALL_PROXY].some(v => v !== PROXY)) process.exit(78)
  require('./net-guard.cjs')
  app.commandLine.appendSwitch('proxy-server', PROXY)
  app.commandLine.appendSwitch('proxy-bypass-list', bypass)
  app.commandLine.appendSwitch('disable-quic')
  app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp')
  const fixed = { mode: 'fixed_servers', proxyRules: PROXY, proxyBypassRules: bypass }
  function pin(target) {
    const set = target.setProxy.bind(target)
    target.setProxy = () => set(fixed)
    target.setProxy().catch(() => app.exit(78))
  }
  app.on('session-created', pin)
  app.whenReady().then(() => pin(app))
}
Object.defineProperty(app, 'isPackaged', {value:false})
app.setName('Lumako')
env.LUMA_VERSION = app.getVersion()
for (const [key,dir] of Object.entries({home:'home',appData:'roaming',userData:'profile',sessionData:'profile',temp:'temp',logs:'logs',crashDumps:'crashes',documents:'work',downloads:'downloads',desktop:'desktop'})) {
  const path = p.join(root, dir)
  fs.mkdirSync(path, { recursive: true })
  app.setPath(key, path)
}
app.setAppLogsPath(p.join(root, 'logs'))
if (fs.existsSync(p.join(root,'restore.json')) && app.requestSingleInstanceLock()) {
  try { require('./restore.cjs').restore(root) }
  catch { if (env.ORCA_BACKGROUND_LAUNCH !== '1') app.whenReady().then(() => require('electron').dialog.showErrorBox('Kopu','没能恢复备份，原数据已保留。')) }
}
// A window or helper that dies says nothing for itself: that it did is noted for the log, by kind alone.
const noteGone = (step, reason) => {
  try {
    if (reason === 'clean-exit' || reason === 'killed' || fs.existsSync(p.join(root, 'diagnostics.off'))) return
    fs.mkdirSync(p.join(root, 'diagnostics'), { recursive: true })
    fs.appendFileSync(p.join(root, 'diagnostics/current.jsonl'), JSON.stringify({ at: Date.now(), event: 'error', step, code: reason }) + '\n')
  } catch {}
}
app.on('render-process-gone', (_event, _contents, details) => noteGone('window', details.reason))
app.on('child-process-gone', (_event, details) => noteGone('runtime', details.reason))
// Link handling, the name Windows shows and window titles follow, taken from boot.cjs when packed (stage.cjs).
