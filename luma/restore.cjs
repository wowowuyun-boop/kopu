'use strict'
// Puts a backup back before Luma opens anything. What it replaces is moved aside as a backup of its own.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

// The same names luma-backup.ts leaves out: a sign-in made since the backup must not stay among backups.
const SECRET_FILE = /credential|\.key$|keypair|auth\.json|token|cookie|login data|local state|\.pem$|\.env$/i

/** A scanner may hold a file for a moment on Windows. */
function move(from, to) {
  for (let tries = 0; ; tries += 1) {
    try {
      return fs.renameSync(from, to)
    } catch (error) {
      if (tries >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
    }
  }
}

/** The workspace lies among the owner's own files: only what is missing there comes back, nothing is gone over. */
function putWorkBack(from, work) {
  for (const entry of work?.entries ?? []) {
    try {
      const kept = path.join(from, 'workspace', entry.path)
      const live = path.join(work.from, entry.path)
      if (path.relative(work.from, live).startsWith('..') || fs.existsSync(live) || hash(kept) !== entry.sha256) continue
      fs.mkdirSync(path.dirname(live), { recursive: true })
      fs.copyFileSync(kept, live, fs.constants.COPYFILE_EXCL)
    } catch (error) {
      // A folder that is not there now must not keep the rest from coming back.
      console.warn('[luma] a file of the workspace was not put back', error.message)
    }
  }
}

function restore(root) {
  const plan = path.join(root, 'restore.json')
  if (!fs.existsSync(plan)) return null
  const { id } = JSON.parse(fs.readFileSync(plan, 'utf8'))
  // Once only: a restore that fails must not run again at every start.
  fs.rmSync(plan)
  const from = path.join(root, 'backups', path.basename(String(id)))
  const manifest = JSON.parse(fs.readFileSync(path.join(from, 'manifest.json'), 'utf8'))
  for (const entry of manifest.entries) {
    if (hash(path.join(from, entry.path)) !== entry.sha256) throw new Error(`备份里的 ${entry.path} 已损坏，没有恢复`)
  }
  const now = new Date()
  const stamp = new Date(now - now.getTimezoneOffset() * 60000).toISOString().replace(/[-:]|\..*/g, '').replace('T', '-')
  let aside = path.join(root, 'backups', `${stamp}-before-restore`)
  for (let n = 2; fs.existsSync(aside); n += 1) aside = path.join(root, 'backups', `${stamp}-${n}-before-restore`)
  const moved = []
  try {
    for (const unit of manifest.units) {
      for (const name of [unit, `${unit}-wal`, `${unit}-shm`]) {
        const live = path.join(root, name)
        if (!fs.existsSync(live)) continue
        const kept = path.join(aside, name)
        fs.mkdirSync(path.dirname(kept), { recursive: true })
        move(live, kept)
        moved.push([live, kept])
      }
    }
    for (const entry of manifest.entries) {
      const live = path.join(root, entry.path)
      fs.mkdirSync(path.dirname(live), { recursive: true })
      fs.copyFileSync(path.join(from, entry.path), live)
    }
    putWorkBack(from, manifest.workspace)
    // Files a backup leaves out on purpose stay as they were.
    for (const name of manifest.skipped) {
      const kept = path.join(aside, name)
      if (fs.existsSync(kept) && !fs.existsSync(path.join(root, name))) {
        fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
        fs.copyFileSync(kept, path.join(root, name))
      }
      // Sign-ins have no place among backups.
      fs.rmSync(kept, { force: true })
    }
  } catch (error) {
    for (const unit of manifest.units) fs.rmSync(path.join(root, unit), { recursive: true, force: true })
    for (const [live, kept] of moved) {
      fs.mkdirSync(path.dirname(live), { recursive: true })
      move(kept, live)
    }
    fs.rmSync(aside, { recursive: true, force: true })
    throw error
  }
  const entries = []
  const walk = (folder) => {
    for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
      const at = path.join(folder, item.name)
      if (item.isDirectory()) walk(at)
      // A bot's links to shared skills are made again when it is next opened.
      else if (item.isSymbolicLink()) continue
      else if (SECRET_FILE.test(item.name)) fs.rmSync(at, { force: true })
      else if (item.isFile()) entries.push({ path: path.relative(aside, at).replaceAll('\\', '/'), bytes: fs.statSync(at).size, sha256: hash(at) })
    }
  }
  fs.mkdirSync(aside, { recursive: true })
  walk(aside)
  const units = [...new Set(moved.map(([live]) => path.relative(root, live).replaceAll('\\', '/')))]
  fs.writeFileSync(path.join(aside, 'manifest.json'), JSON.stringify({ id: path.basename(aside), at: Date.now(), reason: 'before-restore', bytes: entries.reduce((sum, entry) => sum + entry.bytes, 0), files: entries.length, units, entries, skipped: [] }, null, 1))
  return { id, aside: path.basename(aside) }
}

module.exports = { restore }
