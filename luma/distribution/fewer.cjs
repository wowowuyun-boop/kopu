'use strict'
// Installing takes as long as there are files: Windows looks at every single one as it is written, whatever its size.
// So what only ever is read together is put together. Runs on the laid-out folder; the source tree stays as it is.
//   commandLine   out/cli, out/shared and the parts of out/main it uses -> one file
//   interface     out/renderer -> out/ui.asar, the archive Electron reads by itself
//   packages      other people's packages with many files -> one or two files each, under the names they are asked for by
// Everything merged is loaded and compared with the original before that is taken away.
const fs = require('node:fs')
const { createRequire } = require('node:module')
const { execFileSync } = require('node:child_process')
const { join, resolve, relative, dirname, basename, extname, sep } = require('node:path')
const root = resolve(__dirname, '../..')
const need = createRequire(join(root, 'package.json'))
const read = (file) => fs.readFileSync(file, 'utf8')
const slash = (file) => file.replaceAll('\\', '/')

function filesOf(dir, skip = () => false, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name)
    if (skip(entry)) {
      continue
    }
    entry.isDirectory() ? filesOf(file, skip, found) : found.push(file)
  }
  return found
}
function dropEmpty(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      dropEmpty(join(dir, entry.name))
    }
  }
  if (fs.readdirSync(dir).length === 0) {
    fs.rmdirSync(dir)
  }
}


/** The command line: each call used to open hundreds of files. Modules keep believing they lie where they lay. */
function commandLine(app) {
  const esbuild = need('esbuild')
  const out = join(app, 'out')
  const entries = ['cli/cli-main.js', 'cli/mcp/mcp-stdio-bridge.js', 'cli/runtime/app-launch/packaged-cli-interpreter.js']
  const index = read(join(out, 'cli/index.js'))
  const asked = [...index.matchAll(/(?:require|import)\(["']\.\/([^"']+)["']\)/g)].map((hit) => `cli/${hit[1].replace(/\.js$/, '')}.js`)
  if ([...new Set(asked)].sort().join() !== [...entries].sort().join()) {
    throw Error(`The command line starts from other files now: ${asked.join(', ')}`)
  }
  const stubs = entries.map((entry) => {
    const names = [...new Set([...read(join(out, entry)).matchAll(/^exports\.([\w$]+) = /gm)].map((hit) => hit[1]))]
    const up = '../'.repeat(entry.split('/').length - 1)
    return [entry, `"use strict";\nmodule.exports = require("${up}cli/all.js")[${JSON.stringify(entry)}]();\n0 && (module.exports = {${names.join(', ')}});\n`]
  })
  return esbuild.build({
    stdin: { contents: entries.map((entry) => `exports[${JSON.stringify(entry)}] = () => require("./${entry}");`).join('\n'), resolveDir: out, loader: 'js' },
    outfile: join(out, 'cli/all.js'), bundle: true, format: 'cjs', platform: 'node', target: 'node22', packages: 'external', minifyWhitespace: true, logLevel: 'error',
    banner: { js: 'const __here = (file) => require("node:path").join(__dirname, "..", file);' },
    plugins: [{
      name: 'where-it-lay',
      setup(build) {
        build.onLoad({ filter: /\.js$/ }, ({ path }) => {
          const text = read(path)
          const at = JSON.stringify(slash(relative(out, path)))
          return /\b__(?:dir|file)name\b/.test(text)
            ? { contents: `var __filename = __here(${at}), __dirname = require("node:path").dirname(__filename);\n${text}`, loader: 'js' }
            : { contents: text, loader: 'js' }
        })
      }
    }]
  }).then(() => {
    const gone = filesOf(join(out, 'cli')).concat(filesOf(join(out, 'shared')))
    // out/main holds the program too; what the type checker wrote for the command line lies in folders of its own.
    for (const file of filesOf(join(out, 'main'))) {
      const rel = slash(relative(join(out, 'main'), file))
      if (!rel.includes('/') || rel.startsWith('chunks/')) {
        continue
      }
      // A few in such folders are the program's own; those are written by another builder, and stay.
      if (!read(file).includes('Object.defineProperty(exports, "__esModule", { value: true });')) {
        continue
      }
      gone.push(file)
    }
    for (const file of gone) {
      if (!/[\\/]cli[\\/](?:index|all)\.js$/.test(file)) {
        fs.rmSync(file)
      }
    }
    for (const dir of ['cli', 'shared', 'main']) {
      dropEmpty(join(out, dir))
    }
    for (const [entry, text] of stubs) {
      fs.mkdirSync(dirname(join(out, entry)), { recursive: true })
      fs.writeFileSync(join(out, entry), text)
    }
    return gone.length
  })
}

/** Orca's own releases keep the interface in an archive as well. */
async function interfaceFiles(app) {
  const asar = need('@electron/asar')
  const from = join(app, 'out/renderer')
  const count = filesOf(from).length
  const holder = join(app, 'out/ui')
  fs.rmSync(holder, { recursive: true, force: true })
  fs.mkdirSync(holder)
  fs.renameSync(from, join(holder, 'renderer'))
  await asar.createPackage(holder, join(app, 'out/ui.asar'))
  const listed = asar.listPackage(join(app, 'out/ui.asar')).filter((file) => extname(file)).length
  if (listed < count * 0.98) {
    throw Error(`The archive holds ${listed} of ${count} files`)
  }
  fs.rmSync(holder, { recursive: true })
  return count
}

const CODE = /\.[cm]?js$/
/** What finds its files by where it lies, or by names made up as it runs, is left alone. */
const PLACED = /\b__dirname\b|\b__filename\b|\bimport\.meta\b|\bnew (?:Shared)?Worker\b|\bcreateRequire\b|\.node["'\x60]|\.wasm["'\x60]|\bmodule\.(?:paths|parent|children)\b|\brequire\.(?:cache|main|extensions|resolve)\b|\b(?:require|import)\((?!\s*(?:\/\*[^*]*\*\/\s*)?["'][^"'\n]+["']\s*[,)])[^)\s]/

/** Loads what is asked for in a Node of its own, one line of JSON a question. */
function askNode(node, work, questions, script) {
  const file = join(work, 'ask.mjs')
  fs.writeFileSync(file, script)
  fs.writeFileSync(join(work, 'ask.json'), JSON.stringify(questions))
  execFileSync(node, ['--no-warnings', '--experimental-import-meta-resolve', file, join(work, 'ask.json'), join(work, 'answer.json')], { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true, env: { SystemRoot: process.env.SystemRoot, TEMP: work, TMP: work, USERPROFILE: work, APPDATA: work, LOCALAPPDATA: work, PATH: '' }, timeout: 300000 })
  return JSON.parse(read(join(work, 'answer.json')))
}
const RESOLVE = `import fs from 'node:fs'; import { createRequire } from 'node:module'; import { pathToFileURL, fileURLToPath } from 'node:url'
const tried = (find) => { try { return find() } catch { return null } }
fs.writeFileSync(process.argv[3], JSON.stringify(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).map(([from, name]) => [
  tried(() => fileURLToPath(import.meta.resolve(name, pathToFileURL(from).href))), tried(() => createRequire(from).resolve(name))])))
process.exit(0)`
/** What a file gives away: every name, its kind, and for classes and functions what they call themselves and take. */
const LOAD = `import fs from 'node:fs'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url'
process.on('uncaughtException', () => {}); process.on('unhandledRejection', () => {})
const need = createRequire(import.meta.url)
const one = (value) => typeof value === 'function' ? 'function ' + value.name + ' ' + value.length + ' ' + Object.getOwnPropertyNames(value.prototype ?? {}).sort() : value === null ? 'null' : typeof value === 'object' ? 'object ' + Object.keys(value).sort().slice(0, 400) : typeof value + ' ' + String(value).slice(0, 80)
const all = (value) => { const told = { itself: one(value) }; for (const key of value && /^(object|function)$/.test(typeof value) ? Object.keys(value).sort() : []) { try { told[key] = one(value[key]) } catch (error) { told[key] = 'throws ' + error.message } } return told }
const answers = []
for (const file of JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))) {
  const answer = {}
  try { answer.import = all(await import(pathToFileURL(file).href)) } catch (error) { answer.import = 'throws ' + String(error.message).split('\\n')[0] }
  try { answer.require = all(need(file)) } catch (error) { answer.require = 'throws ' + String(error.message).split('\\n')[0] }
  answers.push(answer)
}
fs.writeFileSync(process.argv[3], JSON.stringify(answers))
process.exit(0)`

/**
 * Other people's packages, below the given node_modules. `users`: more folders whose files ask for them.
 * Every name any file mentions keeps answering from the same path; the rest of the package goes into those files.
 */
async function packages(modules, users, node, work, spare = () => false) {
  const esbuild = need('esbuild')
  fs.rmSync(work, { recursive: true, force: true })
  fs.mkdirSync(work, { recursive: true })
  const all = filesOf(modules)
  const holders = new Map() // folder -> { name, files }
  for (const file of all) {
    const rel = slash(relative(modules, file))
    const [, inside] = /^((?:.*\/node_modules\/)?(?:@[^/]+\/)?[^/]+)\//.exec(rel) ?? []
    if (inside) {
      const holder = holders.get(inside) ?? { dir: join(modules, inside), name: inside.replace(/^.*\/node_modules\//, ''), files: [] }
      holder.files.push(file)
      holders.set(inside, holder)
    }
  }
  const wanted = new Map()
  for (const holder of holders.values()) {
    if (holder.files.filter((file) => CODE.test(file)).length >= 8 && fs.existsSync(join(holder.dir, 'package.json')) && !spare(holder.name)) {
      const meta = JSON.parse(read(join(holder.dir, 'package.json')))
      // Names a package has for its own files ("#name") go on being looked up, so those files count as asked for.
      const inner = Object.keys(meta.imports ?? {})
      if (!inner.some((name) => name.includes('*'))) {
        wanted.set(holder.dir, { ...holder, asked: new Map(inner.map((name) => [name, join(holder.dir, 'package.json')])) })
      }
    }
  }
  const names = new Set([...wanted.values()].map((holder) => holder.name))
  // Any text that reads like the name of such a package counts as asking for it, whatever it is really used for.
  for (const file of [...all, ...users.flatMap((dir) => filesOf(dir))]) {
    if (!/\.(?:[cm]?js|json|ya?ml)$/.test(file)) {
      continue
    }
    for (const [, spec] of read(file).matchAll(/["'\x60 ]((?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?:\/[\w.*+-]+)*)["'\x60\s,]/gi)) {
      const name = spec.split('/', spec[0] === '@' ? 2 : 1).join('/')
      if (!names.has(name)) {
        continue
      }
      let holder
      for (let at = dirname(file); !holder && at !== dirname(at); at = dirname(at)) {
        holder = basename(at) === 'node_modules' ? undefined : wanted.get(join(at, 'node_modules', name))
        if (!holder && fs.existsSync(join(at, 'node_modules', name))) {
          break
        }
      }
      holder?.asked.set(spec, file)
    }
  }
  const list = [...wanted.values()]
  const questions = list.flatMap((holder) => [...holder.asked].map(([spec, from]) => [from, spec]))
  const answers = askNode(node, work, questions, RESOLVE)
  let at = 0
  const isModule = (file) => {
    if (!file.endsWith('.js')) {
      return file.endsWith('.mjs')
    }
    for (let dir = dirname(file); ; dir = dirname(dir)) {
      if (fs.existsSync(join(dir, 'package.json'))) {
        return JSON.parse(read(join(dir, 'package.json'))).type === 'module'
      }
    }
  }
  const plans = []
  const skipped = []
  for (const holder of list) {
    const entries = new Set()
    for (let i = 0; i < holder.asked.size; i++) {
      for (const file of answers[at++]) {
        if (file && file.startsWith(holder.dir + sep) && CODE.test(file) && fs.existsSync(file)) {
          entries.add(file)
        }
      }
    }
    const code = holder.files.filter((file) => CODE.test(file))
    if (entries.size === 0 || code.length < entries.size + 6) {
      continue
    }
    const plan = { ...holder, code, made: [] }
    const common = { bundle: true, platform: 'node', target: 'node22', packages: 'external', external: ['#*'], keepNames: true, ignoreAnnotations: true, metafile: true, write: false, logLevel: 'silent', legalComments: 'inline' }
    // A module of the new kind that loads one of the old goes on doing so by its path: two copies of it would not know each other.
    const apart = {
      name: 'old-kind-apart',
      setup(build) {
        build.onResolve({ filter: /^\.\.?\// }, async ({ path, importer, resolveDir, kind, pluginData }) => {
          if (pluginData === 'asked') {
            return undefined
          }
          const found = await build.resolve(path, { importer, resolveDir, kind, pluginData: 'asked' })
          if (found.errors.length > 0 || !CODE.test(found.path) || isModule(found.path)) {
            return found
          }
          entries.add(found.path)
          return { path: 'old-kind:' + slash(relative(holder.dir, found.path)), external: true }
        })
      }
    }
    try {
      const inputs = []
      for (const kind of ['.js', '.mjs']) {
        const own = [...entries].filter((file) => isModule(file) && extname(file) === kind)
        if (own.length > 0) {
          const built = await esbuild.build({ ...common, format: 'esm', splitting: own.length > 1, entryPoints: own, outdir: holder.dir, outbase: holder.dir, outExtension: { '.js': kind }, chunkNames: '_all/[hash]', absWorkingDir: holder.dir, plugins: [apart] })
          inputs.push(...Object.keys(built.metafile.inputs).map((file) => ({ file: join(holder.dir, file), module: true })))
          plan.made.push(...built.outputFiles.map(({ path, text }) => ({
            path,
            text: text.replace(/(["'])old-kind:([^"']+)\1/g, (_, quote, file) => {
              const to = slash(relative(dirname(path), join(holder.dir, file)))
              return quote + (to.startsWith('.') ? to : './' + to) + quote
            })
          })))
        }
      }
      const own = [...entries].filter((file) => !isModule(file))
      if (own.length > 0) {
        const told = own.map((file) => './' + slash(relative(holder.dir, file)))
        const built = await esbuild.build({ ...common, format: 'cjs', absWorkingDir: holder.dir, outfile: join(holder.dir, '_all.cjs'), stdin: { contents: told.map((file) => 'exports[' + JSON.stringify(file) + '] = () => require(' + JSON.stringify(file) + ');').join('\n'), resolveDir: holder.dir, loader: 'js' } })
        inputs.push(...Object.keys(built.metafile.inputs).filter((file) => file !== '<stdin>').map((file) => ({ file: join(holder.dir, file), module: false })))
        plan.made.push({ path: join(holder.dir, '_all.cjs'), text: built.outputFiles[0].text })
        plan.stubs = own.map((file, i) => ({ path: file, told: told[i] }))
      }
      const seen = new Set()
      for (const { file, module } of inputs) {
        if (file.endsWith('.json')) {
          continue
        }
        if (isModule(file) !== module || seen.has(slash(file))) {
          throw Error('mixes both kinds of module: ' + slash(relative(holder.dir, file)))
        }
        if (PLACED.test(read(file))) {
          throw Error('finds files by itself: ' + slash(relative(holder.dir, file)))
        }
        seen.add(slash(file))
      }
      plan.entries = [...entries]
      plans.push(plan)
    } catch (error) {
      skipped.push([holder.name, code.length, String(error.message).split('\n').slice(0, 2).join(' ').replaceAll(holder.dir, '')])
    }
  }
  const files = plans.flatMap((plan) => plan.entries)
  const before = askNode(node, work, files, LOAD)
  const kept = new Map() // everything as it was, until the merged one has shown to be the same
  const put = (plan) => {
    for (const file of plan.code) {
      kept.set(file, fs.readFileSync(file))
      fs.rmSync(file)
    }
    for (const { path, told } of plan.stubs ?? []) {
      const loaded = before[files.indexOf(path)].import
      const names = typeof loaded === 'object' ? Object.keys(loaded).filter((name) => !['itself', 'default', 'module.exports'].includes(name)) : []
      const up = '../'.repeat(slash(relative(plan.dir, path)).split('/').length - 1) || './'
      plan.made.push({ path, text: '"use strict";\nconst all = require("' + up + '_all.cjs");\nmodule.exports = all[' + JSON.stringify(told) + ']();\n// Never run: Node reads the names `import` gets from here.\nif (0) {' + names.map((name) => ' exports[' + JSON.stringify(name) + '] = 0;').join('') + ' }\n' })
    }
    for (const { path, text } of plan.made) {
      fs.mkdirSync(dirname(path), { recursive: true })
      fs.writeFileSync(path, text)
    }
  }
  const back = (plan) => {
    for (const { path } of plan.made) {
      fs.rmSync(path, { force: true })
    }
    for (const file of plan.code) {
      fs.writeFileSync(file, kept.get(file))
    }
  }
  plans.forEach(put)
  const after = askNode(node, work, files, LOAD)
  let saved = 0
  for (const plan of plans) {
    const other = plan.entries.find((file) => JSON.stringify(before[files.indexOf(file)]) !== JSON.stringify(after[files.indexOf(file)]))
    if (other) {
      back(plan)
      skipped.push([plan.name, plan.code.length, 'not the same afterwards: ' + slash(relative(plan.dir, other)), before[files.indexOf(other)], after[files.indexOf(other)]])
      continue
    }
    // Folders of nothing but a package.json said which kind of module lay there.
    for (const file of plan.files) {
      if (basename(file) === 'package.json' && dirname(file) !== plan.dir && fs.readdirSync(dirname(file)).length === 1) {
        fs.rmSync(file)
      }
    }
    dropEmpty(plan.dir)
    saved += plan.files.length - filesOf(plan.dir).length
  }
  return { merged: plans.length, saved, skipped }
}

module.exports = { commandLine, interfaceFiles, packages, filesOf, slash }
