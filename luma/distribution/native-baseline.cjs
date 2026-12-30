'use strict'

// Windows x64 distribution must run on CPUs without AVX/AVX2/AVX-512.
// Never reuse host-optimized binaries from a different checkout or old stage.
const fs = require('node:fs')
const { join, dirname } = require('node:path')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const TARGET = Object.freeze(['-target', 'x86_64-windows-gnu', '-mcpu=baseline'])
const FILES = Object.freeze({
  ...Object.fromEntries(['security', 'registry', 'power'].map(p => [
    `orca_windows_${p}.node`, `engine/app/node_modules/@orca/windows-${p}/build/Release/orca_windows_${p}.node`
  ])),
  'windows_process_tree.node': 'engine/app/node_modules/@vscode/windows-process-tree/build/Release/windows_process_tree.node',
  'orca.exe': 'engine/bin/orca.exe',
  'powershell.exe': 'engine/shim/powershell.exe'
})

function pe(file) {
  const b = fs.readFileSync(file)
  if (b.length < 64 || b.readUInt16LE(0) !== 0x5a4d) throw Error(`Not a PE: ${file}`)
  const p = b.readUInt32LE(60)
  if (b.readUInt32LE(p) !== 0x4550 || b.readUInt16LE(p+4) !== 0x8664 || b.readUInt16LE(p+24) !== 0x20b) throw Error(`Not Windows x64: ${file}`)
  return { b, p }
}

// Electron is renamed to Luma.exe in the installer. Generate the import library
// from the very Electron that will be shipped, rather than a stale cached .lib.
function napiExports(file) {
  const { b, p } = pe(file)
  const sections = p+24+b.readUInt16LE(p+20)
  const offset = rva => {
    for (let i=0; i<b.readUInt16LE(p+6); i++) {
      const s = sections+40*i, va = b.readUInt32LE(s+12), raw = b.readUInt32LE(s+16)
      if (rva >= va && rva-va < raw) return b.readUInt32LE(s+20)+rva-va
    }
    throw Error(`PE export outside file: ${file}`)
  }
  const e = offset(b.readUInt32LE(p+24+112))
  const count = b.readUInt32LE(e+24), names = offset(b.readUInt32LE(e+32))
  const exports = []
  for (let i=0; i<count; i++) {
    const start = offset(b.readUInt32LE(names+4*i)), end = b.indexOf(0,start)
    if (end < start) throw Error('Invalid PE export name')
    const name = b.toString('ascii',start,end)
    if (/^(?:napi|node_api)_[A-Za-z0-9_]+$/.test(name)) exports.push(name)
  }
  if (!exports.includes('napi_get_version') || !exports.includes('napi_create_function')) throw Error('Electron N-API exports missing')
  return exports.sort()
}
const sha = f => createHash('sha256').update(fs.readFileSync(f)).digest('hex')
function nativeCommands(root, headers, out) {
  const addon = join(root, 'node_modules/node-addon-api')
  const inc = ['-I', addon, '-I', headers]
  const sources = dir => fs.readdirSync(dir).filter(f=>f.endsWith('.cc')).sort().map(f=>join(dir,f))
  const lib = join(out,'Luma.lib')
  const opts = [...TARGET,'-shared','-std=c++17','-s','-DNAPI_VERSION=8']
  const commands = ['security','registry','power'].map(part => [
    'c++', ...opts, '-O1', '-DNAPI_DISABLE_CPP_EXCEPTIONS', '-DNODE_API_SWALLOW_UNTHROWABLE_EXCEPTIONS', '-DUNICODE', '-D_UNICODE',
    ...inc, ...sources(join(root,'native',`windows-${part}`,'src')), lib,
    '-ladvapi32','-lcrypt32','-liphlpapi','-lws2_32','-lpowrprof','-o',join(out,`orca_windows_${part}.node`)
  ])
  commands.push(['c++',...opts,'-O2','-fexceptions','-DNAPI_CPP_EXCEPTIONS','-DReserved2=InheritedFromUniqueProcessId',...inc,
    ...sources(join(root,'node_modules/@vscode/windows-process-tree/src')),lib,'-lpsapi','-lntdll','-ladvapi32','-o',join(out,'windows_process_tree.node')])
  for (const [name,source] of [['orca.exe','orca-launcher.c'],['powershell.exe','powershell-shim.c']]) {
    commands.push(['cc',...TARGET,'-municode','-O2','-s',join(root,'luma/native',source),'-o',join(out,name)])
  }
  return commands
}
function buildNativeBaseline({ root, cache, env = process.env, electronPath = join(root,'node_modules/electron/dist/electron.exe') }) {
  const zig = join(cache,'tool/ziglang/zig.exe')
  const nodeVersion = execFileSync(join(cache,'node-dl/node.exe'),['--version'],{encoding:'utf8',env,windowsHide:true}).trim().replace(/^v/,'')
  const headers = join(cache,'npm_config_devdir',nodeVersion,'include/node')
  if (!fs.existsSync(join(headers,'node_api.h'))) throw Error(`Missing Node headers: ${headers}`)
  const dir = fs.mkdtempSync(join(cache,'native-baseline-'))
  const options = {cwd:root,env:{...env,ZIG_GLOBAL_CACHE_DIR:join(cache,'zig'),ZIG_LOCAL_CACHE_DIR:join(dir,'zig-local')},windowsHide:true,stdio:'inherit'}
  fs.writeFileSync(join(dir,'Luma.def'),['LIBRARY Luma.exe','EXPORTS',...napiExports(electronPath),''].join('\n'))
  execFileSync(zig,['dlltool','-m','i386:x86-64','-d',join(dir,'Luma.def'),'-l',join(dir,'Luma.lib')],options)
  for (const args of nativeCommands(root,headers,dir)) {
    console.log('Windows x64 baseline:',args.at(-1))
    execFileSync(zig,args,options)
  }
  const files = Object.fromEntries(Object.keys(FILES).map(name => {
    const f = join(dir,name); pe(f); return [name,sha(f)]
  }))
  return Object.freeze({dir,target:'x86_64-windows-gnu',cpu:'baseline',electronSha:sha(electronPath),files:Object.freeze(files)})
}
function installNativeBaseline(stage, manifest, { legacyLayout = false } = {}) {
  if (manifest?.target !== 'x86_64-windows-gnu' || manifest.cpu !== 'baseline') throw Error('Fresh Windows x64 baseline build required')
  if (sha(join(stage,legacyLayout ? 'Luma.exe' : 'engine/Luma.exe')) !== manifest.electronSha) throw Error('Staged Electron differs from native build Electron')
  for (const name of Object.keys(FILES)) {
    const f = join(manifest.dir,name)
    pe(f)
    if (sha(f) !== manifest.files[name]) throw Error(`Native artifact mismatch: ${name}`)
  }
  for (const [name,relative] of Object.entries(FILES)) {
    const dest = join(stage,legacyLayout ? relative.slice('engine/'.length) : relative)
    fs.mkdirSync(dirname(dest),{recursive:true})
    fs.copyFileSync(join(manifest.dir,name),dest)
  }
}
module.exports = { TARGET, FILES, nativeCommands, buildNativeBaseline, installNativeBaseline }