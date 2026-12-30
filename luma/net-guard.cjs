'use strict'
// Loaded into Luma's main process and, through NODE_OPTIONS, every Node child: outbound sockets may only
// reach this computer, so a request that ignores the proxy fails instead of connecting directly.
const net = require('net')
const dgram = require('dgram')
const MARK = Symbol.for('luma.net-guard')
const proxy = (() => {
  try {
    const url = new URL(process.env.LUMA_PROXY)
    return { host: url.hostname, port: Number(url.port) }
  } catch {
    return null
  }
})()
const DOWN = `代理没有打开，请先启动 v2rayN（连不上 ${proxy ? `${proxy.host}:${proxy.port}` : '代理'}）`

function isLocalHost(host) {
  if (host === undefined || host === null || host === '') return true
  const name = String(host).toLowerCase().replace(/^\[|\]$/g, '').replace(/^::ffff:/, '')
  return (
    name === 'localhost' || name.endsWith('.localhost') || name === '::1' || name === '::' || name === '0.0.0.0' ||
    (net.isIPv4(name) && name.startsWith('127.'))
  )
}

function blocked(host) {
  const error = new Error(`Luma 只允许经代理联网，已拦下对 ${host} 的直接连接`)
  error.code = 'LUMA_DIRECT_BLOCKED'
  return error
}

/** The host and port a Socket.connect call names; null for a pipe. */
function target(args) {
  let first = args[0]
  let second = args[1]
  if (Array.isArray(first)) [first, second] = first
  if (first && typeof first === 'object') return first.path ? null : { host: first.host, port: Number(first.port) }
  if (typeof first === 'string' && !/^\d+$/.test(first)) return null
  return { host: typeof second === 'string' ? second : undefined, port: Number(first) }
}

if (!net.Socket.prototype[MARK]) {
  const connect = net.Socket.prototype.connect
  Object.defineProperty(net.Socket.prototype, MARK, { value: true })
  net.Socket.prototype.connect = function (...args) {
    const to = target(args)
    if (to && !isLocalHost(to.host)) {
      process.nextTick(() => this.destroy(blocked(to.host)))
      return this
    }
    if (to && proxy && to.port === proxy.port) {
      const destroy = this.destroy
      this.destroy = function (error, ...rest) {
        if (error && (error.syscall === 'connect' || error.code === 'ECONNREFUSED') && !error.message.includes(DOWN)) {
          error.message = `${DOWN}：${error.message}`
        }
        return destroy.call(this, error, ...rest)
      }
    }
    return connect.apply(this, args)
  }
  const refuseDatagram = (socket, args, host) => {
    const done = args.findLast((arg) => typeof arg === 'function')
    process.nextTick(() => (done ? done(blocked(host)) : socket.emit('error', blocked(host))))
  }
  for (const [method, skip] of [['send', 1], ['connect', 0]]) {
    const original = dgram.Socket.prototype[method]
    dgram.Socket.prototype[method] = function (...args) {
      const host = args.slice(skip).find((arg) => typeof arg === 'string' && !/^\d+$/.test(arg))
      return isLocalHost(host) ? original.apply(this, args) : refuseDatagram(this, args, host)
    }
  }
  if (process.platform === 'win32' && proxy) {
    // Windows PowerShell 5 ignores proxy variables and follows the system proxy, so commands set ours first.
    const setProxy = `[Net.WebRequest]::DefaultWebProxy=New-Object Net.WebProxy('http://${proxy.host}:${proxy.port}',$false,[string[]]@('^https?://(localhost|127\\.0\\.0\\.1|\\[::1\\])'));`
    const withProxy = (script) => (/^\s*(param\b|using\b|#requires)/i.test(script) || script === '-' ? script : setProxy + script)
    const { ChildProcess } = require('child_process')
    const spawn = ChildProcess.prototype.spawn
    ChildProcess.prototype.spawn = function (options) {
      const args = options?.args
      if (Array.isArray(args) && /(^|[\\/])powershell(\.exe)?$/i.test(options.file ?? '')) {
        const at = args.findIndex((arg) => /^-(c|command|e|ec|enc|encodedcommand)$/i.test(arg))
        if (at > 0 && typeof args[at + 1] === 'string') {
          const encoded = /^-e/i.test(args[at])
          const script = encoded ? Buffer.from(args[at + 1], 'base64').toString('utf16le') : args[at + 1]
          const next = withProxy(script)
          options = { ...options, args: args.with(at + 1, encoded ? Buffer.from(next, 'utf16le').toString('base64') : next) }
        }
      }
      return spawn.call(this, options)
    }
  }
  // Electron's utility processes and workers ignore NODE_OPTIONS, so each is started through this file.
  if (process.versions.electron && process.env.ELECTRON_RUN_AS_NODE === undefined) {
    // Electron drops this from its own environment; the agents it starts still need it.
    process.env.NODE_OPTIONS = `--require="${__filename.replaceAll('\\', '/')}"`
    const threads = require('worker_threads')
    const { pathToFileURL } = require('url')
    const load = `require(${JSON.stringify(__filename)});`
    threads.Worker = class Worker extends threads.Worker {
      constructor(file, options = {}) {
        if (options.eval) {
          super(`${load}\n${file}`, options)
          return
        }
        const url = file instanceof URL ? file.href : pathToFileURL(file).href
        const path = file instanceof URL ? require('url').fileURLToPath(file) : file
        const run = /\.mjs$/i.test(path) ? `import(${JSON.stringify(url)})` : `require(${JSON.stringify(path)})`
        super(`${load}process.argv[1]=${JSON.stringify(path)};${run}`, { ...options, eval: true })
      }
    }
    if (threads.isMainThread && process.type === 'browser') {
      const { utilityProcess } = require('electron')
      const fork = utilityProcess.fork.bind(utilityProcess)
      utilityProcess.fork = (entry, args, options) =>
        fork(__filename, args ?? [], { ...options, env: { ...(options?.env ?? process.env), LUMA_GUARD_ENTRY: entry } })
    }
  }
  try {
    // Covers fetch and http(s) in Electron's main process, where NODE_USE_ENV_PROXY is not read.
    require('http').setGlobalProxyFromEnv?.()
  } catch {}
}

module.exports = { isLocalHost, DOWN, proxy }

const entry = process.env.LUMA_GUARD_ENTRY
if (entry && process.type === 'utility') {
  delete process.env.LUMA_GUARD_ENTRY
  process.argv[1] = entry
  require(entry)
}
