'use strict'
// One command, from any commit:   node luma/distribution/pack.cjs
//   --smoke      names it apart (Lumako QA), so trying it out never meets a real Lumako
//   --skip-build takes out/ as it is
// Leaves the installer, the zip and their checksums in .build/pack/dist/<commit>[-qa].
const fs = require('node:fs')
const { createHash } = require('node:crypto')
const { spawn } = require('node:child_process')
const { basename, dirname, join } = require('node:path')
const { root, cache, work, stage, version, write, layOut } = require('./stage.cjs')
const { ownersWords, scanAll } = require('./scan.cjs')
const { buildNativeBaseline } = require('./native-baseline.cjs')

const smoke = process.argv.includes('--smoke')
const skipBuild = process.argv.includes('--skip-build')
const product = smoke ? 'Kopu QA' : 'Kopu'

function run(program, args, options = {}) {
  return new Promise((resolve, reject) => {
    const log = options.log ? fs.openSync(options.log, 'w') : 'inherit'
    const child = spawn(program, args, { cwd: options.cwd ?? root, env: options.env ?? process.env, windowsHide: true, stdio: ['ignore', log, log] })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve() : reject(Error(`${args.at(-1)} 没成功（${code}）${options.log ? `，看 ${options.log}` : ''}`))))
  })
}
const output = (program, args) => require('node:child_process').execFileSync(program, args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim()
const step = async (words, work) => {
  const start = Date.now()
  const result = await work()
  console.log(`${words}：${((Date.now() - start) / 1000).toFixed(0)} 秒`)
  return result
}

/** Builds see none of the owner's own settings, keys or folders. */
function closedEnv(more) {
  const env = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^(?:ORCA|OPENAI|ANTHROPIC|CLAUDE|CODEX|GITHUB|GH_|ELECTRON|LUMA|NODE_OPTIONS|GOOGLE|GEMINI|DEEPSEEK)/i.test(key)) {
      env[key] = value
    }
  }
  for (const key of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'XDG_CACHE_HOME', 'ELECTRON_CACHE']) {
    env[key] = join(work, 'home', key)
    fs.mkdirSync(env[key], { recursive: true })
  }
  return { ...env, CI: 'true', HUSKY: '0', GOMEMLIMIT: '4GiB', ORCA_BACKGROUND_LAUNCH: '1', ORCA_USER_DATA_PATH: join(work, 'home/profile'), ORCA_DEV_USER_DATA_PATH: join(work, 'home/profile'), ...more }
}

/** The command line is type-checked as it is built, and only one of those may run on this computer at a time. */
async function inLine(work) {
  const folder = join(cache, '排队')
  if (!fs.existsSync(folder)) {
    return work()
  }
  const ticket = join(folder, '类型检查.txt')
  for (let tries = 0; ; tries++) {
    try {
      fs.writeFileSync(ticket, `打包 ${new Date().toISOString()}`, { flag: 'wx' })
      break
    } catch {
      if (tries > 240) {
        throw Error(`一直排不上类型检查：${fs.readFileSync(ticket, 'utf8')}`)
      }
      await new Promise((resolve) => setTimeout(resolve, 5000))
    }
  }
  try {
    return await work()
  } finally {
    fs.rmSync(ticket, { force: true })
  }
}

async function build(logs) {
  fs.rmSync(join(root, 'out'), { recursive: true, force: true })
  // One after another: two at once want more memory than this computer has free.
  for (const target of ['main', 'preload', 'renderer']) {
    await step(`编译 ${target}`, () =>
      run(process.execPath, ['config/scripts/desktop-build/execution/run-electron-vite-build.mjs', '--config', 'config/electron-vite-target.config.cts', '--ignoreConfigWarning'], {
        env: closedEnv({ ORCA_ELECTRON_VITE_TARGET: target }),
        log: join(logs, `${target}.log`)
      })
    )
  }
  await step('编译 cli', () => inLine(() => run(process.execPath, ['config/scripts/cli-build/build-cli.mjs'], { env: closedEnv(), log: join(logs, 'cli.log') })))
}

/** The installer is a small program of ours on what Windows has (.NET Framework), with the files behind it; see installer/. */
async function installerProgram(to, logs) {
  const from = join(__dirname, 'installer')
  const about = { Title: `${product} 安装程序`, Product: product, Company: 'Kopu', Copyright: 'Kopu contributors', InformationalVersion: version }
  // Installed by the NSIS versions (until 0.1.1-test17) and no longer part of the program; those left no list of their files.
  const before = ['许可证\\NSIS.txt']
  write(join(work, 'Product.cs'), `\ufeffusing System.Reflection;
[assembly: AssemblyVersion("0.1.0.5")]
${Object.entries(about).map(([key, text]) => `[assembly: Assembly${key}(${JSON.stringify(text)})]`).join('\n')}
static class Product {
    public static readonly string Name = ${JSON.stringify(product)}, Version = ${JSON.stringify(version)};
    public static readonly string[] Before = { ${before.map((file) => JSON.stringify(file)).join(', ')} };
}
`)
  const compile = (out, options, files) =>
    run(join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), ['/nologo', '/platform:x64', '/optimize+', '/codepage:65001', '/nowarn:649', `/out:${out}`, ...options, ...files], { log: join(logs, 'installer.log') })
  const program = join(work, 'setup-program.exe')
  const packer = join(work, 'setup-pack.exe')
  await compile(program, ['/target:winexe', `/win32icon:${join(work, 'Kopu.ico')}`, `/win32manifest:${join(from, 'app.manifest')}`], [...['Setup.cs', 'Window.cs', 'Payload.cs'].map((file) => join(from, file)), join(work, 'Product.cs')])
  await compile(packer, [], ['Pack.cs', 'Payload.cs'].map((file) => join(from, file)))
  await run(packer, [program, stage, join(work, 'Uninstall.exe'), to], { log: join(logs, 'installer.log') })
}

const digest = (file, algorithm = 'sha256', encoding = 'hex') =>
  new Promise((resolve, reject) => {
    const hash = createHash(algorithm)
    fs.createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('error', reject).on('end', () => resolve(hash.digest(encoding)))
  })

async function main() {
  const commit = output('git', ['rev-parse', '--short=8', 'HEAD'])
  const dirty = output('git', ['status', '--porcelain', '--', 'src', 'luma', 'config', 'package.json'])
  if (dirty && !smoke) {
    throw Error(`有没提交的改动，先提交再打包：\n${dirty}`)
  }
  const words = ownersWords(cache, root)
  const dist = join(work, 'dist', `${commit}${smoke ? '-qa' : ''}`)
  const logs = join(work, 'log')
  fs.mkdirSync(logs, { recursive: true })
  if (!skipBuild) {
    await build(logs)
  }
  const native = await step('Build Windows x64 baseline native components', () => buildNativeBaseline({ root, cache, env: closedEnv() }))
  await step('摆放文件', () => layOut(smoke, native))
  const checked = await step('查有没有带进主人的东西', () => scanAll(stage, words))
  if (checked.found.length > 0) {
    throw Error(`包里有不该带出去的东西，没有打包：\n${checked.found.slice(0, 40).join('\n')}`)
  }
  if (checked.longest > 170) {
    throw Error(`有文件路径太长（${checked.longest}），装到别人那里会放不下`)
  }

  fs.rmSync(dist, { recursive: true, force: true })
  fs.mkdirSync(dist, { recursive: true })
  const name = `Kopu-${version}${smoke ? '-qa' : ''}`
  const installer = join(dist, `${name}-Setup.exe`)
  const zip = join(dist, `${name}-解压即用.zip`)
  await step('做安装程序和 zip', () =>
    Promise.all([
      installerProgram(installer, logs),
      run(join(process.env.SystemRoot, 'System32/tar.exe'), ['-a', '-c', '-f', zip, '--options', 'hdrcharset=UTF-8', '-C', dirname(stage), basename(stage)], { log: join(logs, 'zip.log') })
    ])
  )
  const sha512 = await digest(installer, 'sha512', 'base64')
  const size = fs.statSync(installer).size
  write(join(dist, 'latest.yml'), [
    'version: ' + version, 'files:', '  - url: ' + basename(installer), '    sha512: ' + sha512, '    size: ' + size,
    'path: ' + basename(installer), 'sha512: ' + sha512, 'releaseDate: ' + JSON.stringify(new Date().toISOString()), ''
  ].join('\n'))
  const sums = []
  for (const file of [installer, zip]) {
    sums.push(`${await digest(file)}  ${file.slice(dist.length + 1)}  ${(fs.statSync(file).size / 1024 / 1024).toFixed(0)}MB`)
  }
  write(join(dist, '校验.txt'), `提交 ${commit}，${checked.files} 个文件，${(checked.bytes / 1024 / 1024).toFixed(0)}MB\r\n${sums.join('\r\n')}\r\n`)
  console.log(`打好了：${dist}\n${sums.join('\n')}`)
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
