'use strict'
// Lays out the program as it goes to other people: engine/ (Electron, Node, DeepSeek Harness, the built app), a small
// launcher, and the notices. Nothing of the owner's folder is read; every part comes from the source tree or from .build.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { createRequire } = require('node:module')
const { execFileSync } = require('node:child_process')
const { installNativeBaseline } = require('./native-baseline.cjs')
const { commandLine, interfaceFiles, packages } = require('./fewer.cjs')
const { join, resolve, dirname, basename } = path

const root = resolve(__dirname, '../..')
const cache = resolve(root, '../.build')
const work = join(cache, 'pack')
/** Named as the zip unpacks it. */
const stage = join(work, 'stage/Kopu')
const engine = join(stage, 'engine')
const app = join(engine, 'app')
/** The app's packages before any of them is merged. */
const appModules = join(work, 'app-modules')
// "-test99" would come after "-test100", as text; "-test.99" and "-test.100" are compared as numbers.
const version = '0.1.2-test.23'
const updateFeed = process.argv.find((arg) => arg.startsWith('--update-url='))?.slice('--update-url='.length)
if (updateFeed) {
  const url = new URL(updateFeed)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw Error('更新地址只接受不带账号、参数的 HTTPS 文件夹')
}
const from = (file) => join(root, 'luma', file)
const read = (file) => fs.readFileSync(file, 'utf8')
const write = (file, data) => {
  fs.mkdirSync(dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
}
const copy = (a, b) => {
  fs.mkdirSync(dirname(b), { recursive: true })
  fs.copyFileSync(a, b)
}
/** A change that must be there to be made: text that moved on stops the packing instead of slipping by. */
const swap = (text, before, after) => {
  if (text.split(before).length !== 2) {
    throw Error(`Expected exactly once: ${before}`)
  }
  return text.replace(before, () => after)
}

function tree(source, target, skip, top = source) {
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const file = join(source, entry.name)
    const relative = path.relative(top, file).replaceAll('\\', '/')
    if (skip(relative, entry)) {
      continue
    }
    if (entry.isSymbolicLink()) {
      throw Error(`Unexpected link: ${relative}`)
    }
    if (entry.isDirectory()) {
      tree(file, join(target, entry.name), skip, top)
    } else {
      copy(file, join(target, entry.name))
    }
  }
}

/** Left out everywhere: tests, sources, other systems' parts, and the two libraries that may not simply be passed on. */
const LGPL = /^(?:@deepseek-ai\/libreoffice-kit-win32-x64|@img\/sharp-win32-x64)$/
function omit(rel, entry) {
  return (
    /^(?:\.git|\.github|\.cache|\.bin|\.package-lock\.json|__fixtures__|__tests__|__snapshots__|tests?|examples?|fixtures|benchmarks?|docs|coverage|\.npmrc|\.env)$/i.test(entry.name) ||
    /\.d\.[cm]ts$|^README\.i18n\.yaml$|^\.(?:eslintrc|nycrc|jshintrc|editorconfig|prettierrc)/i.test(entry.name) ||
    // Titles of DeepSeek Harness' plugins. It takes the languages it finds; ours are Chinese and English.
    /(^|\/)@deepseek-ai\/[^/]+\/locale\/(?:de|es|fr|ja|pt|ru)\.json$/.test(rel) ||
    /\.(?:gypi?|hh|ts|tsx|map|pdb|mdx|spec\.js|test\.js|test\.mjs|log|pem|key|pyc|obj|lib|a|o|cc|cpp|h|tgz|zip|bak)$/i.test(rel) ||
    /[.-]fixture\./.test(rel) ||
    (/\.md$/i.test(rel) && !/licen[cs]e|copyright|copying|notice|skill\.md/i.test(entry.name)) ||
    // Builds for other systems sit in folders of that name; a program file so called (linux-libc-probe.js) is needed here.
    (/(^|\/)(darwin-|linux-|win32-(?:arm|ia)|freebsd-|android-)/.test(rel) && !/\.[cm]?js$/.test(rel)) ||
    /(^|\/)node-pty\/(?:build|src|third_party)(\/|$)/.test(rel) ||
    /^@deepseek-ai\/(?:dsh-cua-windows\/native|dsh-experimental-inspector\/lib\/devtools)$/.test(rel) ||
    /(^|\/)@deepseek-ai\/[^/]+\/src$/.test(rel) ||
    LGPL.test(rel)
  )
}

const FREE = /^(?:\(?(?:MIT|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|ISC|0BSD|BlueOak-1\.0\.0|Unlicense|CC0-1\.0|Python-2\.0|MPL-2\.0|Orca MIT)(?: (?:OR|AND) (?=\w))?)+\)?$/
const notice = new Set()
function note(name, version, license) {
  if (!FREE.test(license ?? '')) {
    throw Error(`License not cleared: ${name} ${version} ${license}`)
  }
  notice.add(`${name} ${version} ${license}`)
}
function licenseOf(name, meta, folder) {
  if (meta.license) {
    return meta.license
  }
  if (name === '@orca/process-host') {
    return 'Orca MIT'
  }
  // ssh2 and its helpers name no license in package.json; their LICENSE is the MIT text.
  return /^Copyright Brian White[\s\S]*Permission is hereby granted, free of charge/.test(read(join(folder, 'LICENSE'))) ? 'MIT' : undefined
}

const seen = new Map()
function dep(name, parent, target, optional = false) {
  const source = createRequire(join(parent, 'package.json'))
    .resolve.paths(name)
    ?.map((dir) => join(dir, name))
    .find((dir) => fs.existsSync(join(dir, 'package.json')))
  if (!source) {
    if (optional) {
      return
    }
    throw Error(`Missing dependency ${name}`)
  }
  const actual = fs.realpathSync(source)
  if (seen.get(name) === actual) {
    return
  }
  const dest = join(seen.has(name) ? target : app, 'node_modules', name)
  if (!seen.has(name)) {
    seen.set(name, actual)
  }
  if (fs.existsSync(join(dest, 'package.json'))) {
    return
  }
  const meta = JSON.parse(read(join(actual, 'package.json')))
  note(name, meta.version, licenseOf(name, meta, actual))
  tree(actual, dest, (rel, entry) => ['node_modules', 'build', 'third_party'].includes(entry.name) || omit(rel, entry))
  for (const next of Object.keys(meta.dependencies ?? {})) {
    dep(next, actual, dest)
  }
  for (const next of Object.keys(meta.optionalDependencies ?? {})) {
    if (!/linux|arm64|darwin|freebsd|android|wasm|ia32/.test(next)) {
      dep(next, actual, dest, true)
    }
  }
}

/** What the interface was built from is folded into its files, so every notice is gathered here instead. */
const BUILD_ONLY = /^(?:@stablyai\/playwright|oxlint|@anthropic-ai\/claude-agent-sdk$|lightningcss|caniuse-lite$)/
function bundledNotices() {
  const texts = new Map()
  const bare = []
  const store = join(root, 'node_modules/.pnpm')
  const packages = fs.readdirSync(store).flatMap((holder) => {
    const inside = join(store, holder, 'node_modules')
    return !fs.existsSync(inside) ? [] : fs.readdirSync(inside, { withFileTypes: true }).flatMap((entry) =>
      entry.name.startsWith('@')
        ? fs.readdirSync(join(inside, entry.name), { withFileTypes: true }).filter((next) => next.isDirectory()).map((next) => [`${entry.name}/${next.name}`, join(inside, entry.name, next.name)])
        : entry.isDirectory() ? [[entry.name, join(inside, entry.name)]] : []
    )
  })
  for (const [name, folder] of packages.toSorted(([a], [b]) => (a < b ? -1 : 1))) {
    if (BUILD_ONLY.test(name) || !fs.existsSync(join(folder, 'package.json'))) {
      continue
    }
    const meta = JSON.parse(read(join(folder, 'package.json')))
    const license = typeof meta.license === 'string' ? meta.license : (meta.license ?? meta.licenses?.[0])?.type
    // heic-to is LGPL: Orca keeps it in a file of its own, with its notices in app/resources/licenses/heic-to.
    if (!license || (!FREE.test(license) && !/^(?:apache-2\.0|LGPL-3\.0|\(?WTFPL.*|WTFPL|\(MPL-2\.0 OR Apache-2\.0\)|\(MIT AND Zlib\))$/.test(license)) || (license === 'LGPL-3.0' && name !== 'heic-to')) {
      throw Error(`License not cleared: ${name} ${license}`)
    }
    const file = fs.readdirSync(folder).find((file) => /^(?:licen[cs]e|copying)/i.test(file) && fs.statSync(join(folder, file)).isFile())
    const label = `${name} ${meta.version} (${license})`
    if (file) {
      const text = read(join(folder, file)).replaceAll('\r\n', '\n').trim()
      texts.set(text, [...(texts.get(text) ?? []), label])
    } else {
      bare.push(label)
    }
  }
  const line = '-'.repeat(72)
  write(join(stage, '许可证/界面用到的组件.txt'), [...[...texts].map(([text, labels]) => `${labels.join('\n')}\n\n${text}`), `没有单独附许可证文件的，许可证写在各自名字后面：\n${bare.join('\n')}`].join(`\n${line}\n`))
}

const told = (what, { merged, saved, skipped }) =>
  console.log(`${what}：合并了 ${merged} 个组件，少 ${saved} 个文件；保持原样：${skipped.map(([name]) => name).join('、')}`)

/** Everything that does not change with our own code. */
async function runtime() {
  const electron = join(root, 'node_modules/electron/dist')
  tree(electron, engine, (rel) => rel === 'electron.exe' || (rel.startsWith('locales/') && !/^(zh-CN|en-US)\.pak$/.test(basename(rel))))
  copy(join(electron, 'electron.exe'), join(engine, 'Luma.exe'))
  // The native Orca browser resolver checks Electron's resources directory first.
  copy(
    join(root, 'node_modules/@agent-browser/cli-win32-x64-msvc/bin/agent-browser.exe'),
    join(engine, 'resources/agent-browser-win32-x64.exe')
  )
  copy(join(root, 'LICENSE'), join(stage, '许可证/Orca-MIT.txt'))
  copy(from('LICENSE-Bloub.txt'), join(stage, '许可证/Bloub-MIT.txt'))
  copy(join(root, 'src/renderer/src/luma/opening/LICENSE-zan-cat.txt'), join(stage, '许可证/Zan-cat-MIT.txt'))
  copy(join(electron, 'LICENSE'), join(stage, '许可证/Electron-MIT.txt'))
  copy(join(cache, 'node-dl/LICENSE'), join(stage, '许可证/Node.js.txt'))
  copy(join(cache, 'node-dl/node.exe'), join(engine, 'providers/bin/node.exe'))
  copy(from('providers/bin/dsh.cmd'), join(engine, 'providers/bin/dsh.cmd'))

  const modules = join(work, 'dsh/node_modules')
  const locked = JSON.parse(read(from('providers/dsh/package-lock.json'))).packages
  const installed = JSON.parse(read(join(modules, '.package-lock.json'))).packages
  for (const [key, meta] of Object.entries(installed)) {
    const name = key.replace(/^node_modules\//, '')
    if (omit(name, { name: basename(key) })) {
      continue
    }
    if (meta.integrity !== locked[key]?.integrity) {
      throw Error(`Not the locked DeepSeek Harness part: ${key}`)
    }
    note(name, meta.version, meta.license)
  }
  const harness = join(engine, 'providers/dsh/node_modules')
  tree(modules, harness, omit)
  const own = join(harness, '@deepseek-ai')
  const terms = read(join(own, 'dsh/LICENSE'))
  for (const name of fs.readdirSync(own)) {
    const file = join(own, name, 'LICENSE')
    if (name !== 'dsh' && fs.existsSync(file) && read(file) === terms) {
      fs.rmSync(file)
    }
  }
  // Its own parts find each other, and their files, by name as they run; those stay as they are.
  told('DeepSeek Harness', await packages(harness, [], join(engine, 'providers/bin/node.exe'), join(work, 'merge'), (name) => name.startsWith('@deepseek-ai/')))

  const names = Object.keys(JSON.parse(read(join(root, 'package.json'))).dependencies)
  // Claude's kit is under Anthropic's own terms; serve-sim is for Apple's simulators.
  for (const name of names.filter((name) => !['@anthropic-ai/claude-agent-sdk', 'serve-sim'].includes(name))) {
    dep(name, root, app)
  }
  dep('electron-updater', root, app)
  // Orca lists these for building only, but the files the command line shares with the app load them as they run.
  for (const name of ['@noble/hashes', 'stream-json', 'stream-chain', 'fflate', '@modelcontextprotocol/sdk']) {
    dep(name, root, app)
  }
  for (const part of ['power', 'registry', 'security']) {
    dep(`@orca/windows-${part}`, root, app)
  }
  dep('@vscode/windows-process-tree', root, app)
  tree(join(root, 'resources'), join(app, 'resources'), (rel, entry) => /^(?:darwin|linux|build|icon-source|onboarding)$/.test(rel) || /^(?:__tests__|\.DS_Store)$/.test(entry.name))
  bundledNotices()
  write(join(stage, '许可证/清单.txt'), [
    `Kopu ${version} 里用到的别家程序和许可证`,
    '',
    'Orca                 MIT        许可证/Orca-MIT.txt（Kopu 由它修改而来）',
    'Bloub                MIT        许可证/Bloub-MIT.txt（头像动画及白肚皮青蛙改编代码）',
    'Electron、Chromium   MIT 等     许可证/Electron-MIT.txt、engine/LICENSES.chromium.html',
    'Node.js              MIT 等     许可证/Node.js.txt',
    'DeepSeek Harness     MIT        engine/providers/dsh/node_modules/@deepseek-ai/dsh/LICENSE',
    '界面里用到的组件     MIT 等     许可证/界面用到的组件.txt',
    'heic-to（转照片）    LGPL-3.0   engine/app/resources/licenses/heic-to，单独一个文件，可以换掉',
    '',
    '没有放进来的：Codex、Antigravity、Claude 的程序，LibreOffice 和 libvips 的程序库。',
    '@deepseek-ai/libreoffice-kit 是 MPL-2.0，没有改过，源码：https://registry.npmjs.org/@deepseek-ai/libreoffice-kit/-/libreoffice-kit-0.2.5.tgz',
    '',
    '为了安装更快，下列组件中文件较多的，代码合并成了少数几个文件（_all.cjs、_all 文件夹及原来的入口文件），功能没有改动。',
    '以下组件的许可证原文在各自的文件夹里；@deepseek-ai 各组件与 @deepseek-ai/dsh 的许可证相同，只放那一份：',
    ...[...notice].sort()
  ].join('\r\n'))
  fs.rmSync(appModules, { recursive: true, force: true })
  fs.renameSync(join(app, 'node_modules'), appModules)
}

/** The part of boot.cjs both packages share is taken from it, so there is one of each; how to go online is not shared. */
function bootText(smoke = false) {
  const own = read(from('boot.cjs')).replaceAll('\r\n', '\n')
  const cut = (start, end) => {
    const [a, b] = [own.indexOf(start), end ? own.indexOf(end) : own.length]
    if (a < 0 || b < a) {
      throw Error(`boot.cjs has moved on: ${start}`)
    }
    return own.slice(a, b)
  }
  const links = cut('const {shell}', 'let proxyDown=false')
  const titles = cut('const shown=')
  if (!links.includes('openAsOwner') || !links.includes('nameForWindows') || !titles.includes('out/main/index.js') || /proxy/i.test(links + titles)) {
    throw Error('boot.cjs has moved on')
  }
  return `${read(join(__dirname, 'public.cjs'))}\n${links}${smoke ? '' : "if(env.ORCA_BACKGROUND_LAUNCH!=='1')void nameForWindows()\n"}${titles}`
}
function guardText() {
  let text = read(from('net-guard.cjs')).replaceAll('\r\n', '\n')
  text = swap(text, 'Number(url.port)', 'Number(url.port) || 80')
  text = swap(text, 'if (to && !isLocalHost(to.host))', 'if (to && !isLocalHost(to.host) && !(to.host === proxy?.host && to.port === proxy.port))')
  return swap(text, '代理没有打开，请先启动 v2rayN', '代理连不上，请检查设置里的代理地址')
}

/** Our own code as it was just built. */
async function frontend(smoke) {
  const out = join(app, 'out')
  fs.rmSync(out, { recursive: true, force: true })
  tree(join(root, 'out'), out, omit)
  const cli = join(out, 'cli/index.js')
  const guard = read(from('pack.ps1')).match(/\$guard='(.*)'/)[1]
  write(cli, read(cli).replace(/^["']use strict["'];?/m, (line) => `${line}\n${guard}`))
  if (!read(cli).includes(guard)) {
    throw Error('The command line has no place for its guard')
  }
  await commandLine(app)
  await interfaceFiles(app)
  for (const file of ['kopu.png', 'restore.cjs']) {
    copy(from(file), join(app, file))
  }
  fs.rmSync(join(app, 'guard'), { recursive: true, force: true })
  tree(from('guard'), join(app, 'guard'), (rel) => !rel.endsWith('.mjs') || rel.includes('.test.'))
  const feed = join(app, 'dev-app-update.yml')
  if (updateFeed) write(feed, JSON.stringify({ provider: 'generic', url: updateFeed, updaterCacheDirName: 'lumako-updater' }))
  else fs.rmSync(feed, { force: true })
  write(join(app, 'boot.cjs'), bootText(smoke))
  write(join(app, 'net-guard.cjs'), guardText())
  write(join(app, 'package.json'), JSON.stringify({ name: 'lumako', productName: 'Kopu', version, main: 'boot.cjs' }))
  // Which of a package's names are asked for changes with our code, so this is done anew each time.
  told('Kopu', await packages(join(app, 'node_modules'), ['out/main', 'out/cli', 'out/preload', 'guard', 'resources'].map((dir) => join(app, dir)), join(engine, 'providers/bin/node.exe'), join(work, 'merge')))
  copy(from('docs/给测试的人看的.txt'), join(stage, '给测试的人看的.txt'))

  copy(from('kopu.ico'), join(work, 'Kopu.ico'))
  execFileSync(join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), [
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001', `/win32icon:${join(work, 'Kopu.ico')}`,
    `/out:${join(stage, 'Kopu.exe')}`, ...(smoke ? ['/define:SMOKE'] : []), join(__dirname, 'Launcher.cs')
  ], { stdio: 'inherit', windowsHide: true })
  execFileSync(join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), [
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001', `/win32icon:${join(work, 'Kopu.ico')}`,
    `/out:${join(stage, 'engine/Picker.exe')}`, join(__dirname, 'Picker.cs')
  ], { stdio: 'inherit', windowsHide: true })
}

/** The big, unchanging part is laid out again only when something it is made of has changed. */
async function layOut(smoke, native) {
  if (!native?.electronSha) throw Error('Fresh Windows x64 baseline build required')
  const parts = ['package.json', 'pnpm-lock.yaml', 'luma/providers/dsh/package-lock.json', 'luma/distribution/stage.cjs', 'luma/distribution/fewer.cjs', 'luma/distribution/native-baseline.cjs']
  const mark = createHash('sha256').update(parts.map((file) => read(join(root, file)).replaceAll('\r\n', '\n')).join('\0')).update(native.electronSha).digest('hex')
  const marked = join(work, 'stage.made-of')
  if (!fs.existsSync(marked) || read(marked) !== mark) {
    fs.rmSync(marked, { force: true })
    fs.rmSync(stage, { recursive: true, force: true })
    await runtime()
    write(marked, mark)
  }
  fs.rmSync(join(app, 'node_modules'), { recursive: true, force: true })
  fs.cpSync(appModules, join(app, 'node_modules'), { recursive: true })
  installNativeBaseline(stage, native)
  await frontend(smoke)
}

module.exports = { root, cache, work, stage, version, read, write, bootText, guardText, layOut }
