'use strict'
// Looks through every file that is about to go to other people for anything of the owner's. One hit and nothing is packed.
const fs = require('node:fs')
const os = require('node:os')
const { join, relative } = require('node:path')
const { isMainThread, parentPort, Worker, workerData } = require('node:worker_threads')

const NAMES = /(?:^|[\\/])(?:\.env(?:\..*)?|\.credentials.*|credentials\.json|auth\.json|oauth_creds\.json|proxy\.json|network\.txt|launch\.json|diagnostics(?:\.txt|\.jsonl)?|LumaData.*|.*\.(?:sqlite3?|sqlite-wal|db|log|jsonl|pem|pfx|key|pdb|map|lnk))$/i
const SHAPES = [
  ['密钥', /\b(?:sk-(?:ant-|proj-)?[A-Za-z0-9]{24,}|AIza[\w-]{35}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{60,}|xox[baprs]-\d{8,}[\w-]{10,}|ya29\.[\w-]{40,}|AKIA[0-9A-Z]{16}(?![0-9A-Z]))/],
  ['私钥', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\s+[A-Za-z0-9+/=]{40,}/],
  ['本机路径', /[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)(?!(?:Public|Default|All Users|name|me|you|user|username|example|alice|bob|test|runner|runneradmin|someone|foo|USERNAME)\b)[\w.-]{2,}(?:\\{1,2}|\/)/i]
]

/** What only this computer says: who is signed in, their folders and addresses. Extra words come from a file kept out of git. */
function ownersWords(cache, root) {
  const { username, homedir } = os.userInfo()
  const words = [homedir, root, cache, os.hostname(), 'LumaData-user', '127.0.0.1:10809']
  const extra = join(cache, 'pack/owner-words.txt')
  if (!fs.existsSync(extra)) {
    throw Error(`先在 ${extra} 里写上主人的邮箱和别的不能带出去的词，一行一个。`)
  }
  words.push(...fs.readFileSync(extra, 'utf8').split(/\r?\n/).map((line) => line.trim()).filter(Boolean))
  return { username, words: words.flatMap((word) => [word, word.replaceAll('\\', '/'), word.replaceAll('\\', '\\\\')]) }
}

function finder({ username, words }) {
  const escaped = [...new Set(words.filter((word) => word.length > 3))].map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const own = new RegExp(`${escaped.join('|')}|[\\\\/]${username}[\\\\/"'\\s]`, 'i')
  return (text) => {
    for (const [what, shape] of [['主人的信息', own], ...SHAPES]) {
      const hit = shape.exec(text)
      if (hit) {
        // Where, not what: this report is read by people too.
        return `${what}（第 ${hit.index} 个字附近，${hit[0].length} 个字）`
      }
    }
    return null
  }
}

/** `part`: every `of`th file only, so several can share the reading. */
function scan(folder, words, part = { at: 0, of: 1 }) {
  const find = finder(words)
  const found = []
  let files = 0
  let bytes = 0
  let longest = 0
  let seen = 0
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name)
      const rel = relative(folder, file).replaceAll('\\', '/')
      longest = Math.max(longest, rel.length)
      if (entry.isSymbolicLink()) {
        found.push(`${rel}：是链接`)
      } else if (entry.isDirectory()) {
        walk(file)
      } else if (seen++ % part.of === part.at) {
        files++
        if (NAMES.test(rel)) {
          found.push(`${rel}：这种文件不该进包`)
        }
        const data = fs.readFileSync(file)
        bytes += data.length
        // latin1 finds plain words in programs too; Windows programs also hold words two bytes a letter.
        const plain = data.toString('latin1')
        const wide = data.subarray(0, 2).includes(0) || /\.(?:exe|dll|node)$/i.test(rel) ? data.toString('utf16le') : ''
        const hit = find(plain) ?? (wide && find(wide))
        if (hit) {
          found.push(`${rel}：${hit}`)
        }
      }
    }
  }
  walk(folder)
  return { found, files, bytes, longest }
}

/** The same with four readers at once. */
async function scanAll(folder, words) {
  const parts = await Promise.all(
    [0, 1, 2, 3].map(
      (at) =>
        new Promise((resolve, reject) => {
          const reader = new Worker(__filename, { workerData: { folder, words, part: { at, of: 4 } } })
          reader.on('message', resolve).on('error', reject)
        })
    )
  )
  return parts.reduce((all, one) => ({
    found: [...all.found, ...one.found],
    files: all.files + one.files,
    bytes: all.bytes + one.bytes,
    longest: Math.max(all.longest, one.longest)
  }))
}

if (!isMainThread && workerData?.part) {
  parentPort.postMessage(scan(workerData.folder, workerData.words, workerData.part))
}
module.exports = { finder, ownersWords, scan, scanAll }
