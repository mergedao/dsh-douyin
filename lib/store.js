/**
 * dsh-douyin — local content library.
 *
 * The CLI is read-only and pages ≤30 items at a time; a workbench needs a
 * durable, deduplicated copy so questions like "last month's titles" or "which
 * videos still have no text" don't re-hit the API every turn.
 *
 * Layout (all under the configured libraryDir, default ~/.dsh-douyin):
 *   videos.jsonl     one canonical video per line
 *   favorites.jsonl  one canonical favorite per line
 *   state.json       sync bookkeeping (counts, last sync, high-water marks)
 *   exports/         generated markdown / csv / json
 *
 * JSONL over a database: no native dependency, human-inspectable, atomic
 * rewrite is cheap at creator-library sizes (hundreds to a few thousand).
 *
 * @module lib/store.js
 */

import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

export const FILES = {
  videos: 'videos.jsonl',
  favorites: 'favorites.jsonl',
  state: 'state.json',
}

export function defaultLibraryDir() {
  return join(homedir(), '.dsh-douyin')
}

export function libraryPaths(dir) {
  return {
    dir,
    videos: join(dir, FILES.videos),
    favorites: join(dir, FILES.favorites),
    state: join(dir, FILES.state),
    exports: join(dir, 'exports'),
  }
}

async function readJsonl(path) {
  let text
  try {
    text = await fs.readFile(path, 'utf8')
  } catch (err) {
    if (err?.code === 'ENOENT') return []
    throw err
  }
  const rows = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const row = JSON.parse(trimmed)
      if (row && typeof row === 'object') rows.push(row)
    } catch {
      /* a torn last line from a crash — skip it */
    }
  }
  return rows
}

async function writeAtomic(path, text) {
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, text, 'utf8')
  await fs.rename(tmp, path)
}

async function readState(path) {
  try {
    const parsed = JSON.parse(await fs.readFile(path, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/** Load the whole library into memory maps. */
export async function loadLibrary(dir) {
  const paths = libraryPaths(dir)
  const [videos, favorites, state] = await Promise.all([
    readJsonl(paths.videos),
    readJsonl(paths.favorites),
    readState(paths.state),
  ])
  return {
    paths,
    videos: new Map(videos.map((row) => [row.id, row])),
    favorites: new Map(favorites.map((row) => [row.id, row])),
    state: state && typeof state === 'object' ? state : {},
  }
}

/**
 * Merge records into a map. Incoming null/undefined never erases a stored
 * value; `firstSeenAt` is preserved, `lastSeenAt` always moves forward.
 *
 * @returns {{added: number, updated: number}}
 */
export function upsert(map, records, now = Date.now()) {
  let added = 0
  let updated = 0
  for (const record of records) {
    if (!record?.id) continue
    const existing = map.get(record.id)
    if (!existing) {
      map.set(record.id, { ...record, firstSeenAt: now, lastSeenAt: now })
      added += 1
      continue
    }
    const merged = { ...existing }
    let changed = false
    for (const [key, value] of Object.entries(record)) {
      if (value === null || value === undefined || value === '') continue
      if (merged[key] !== value) {
        merged[key] = value
        changed = true
      }
    }
    merged.firstSeenAt = existing.firstSeenAt ?? now
    merged.lastSeenAt = now
    map.set(record.id, merged)
    if (changed) updated += 1
  }
  return { added, updated }
}

function serialize(map) {
  const rows = [...map.values()].sort((a, b) => (b.createTime ?? b.collectTime ?? 0) - (a.createTime ?? a.collectTime ?? 0))
  return rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '')
}

/** Persist videos, favorites and state. */
export async function saveLibrary(library) {
  const { paths } = library
  await fs.mkdir(paths.dir, { recursive: true })
  const state = {
    ...library.state,
    videoCount: library.videos.size,
    favoriteCount: library.favorites.size,
    updatedAt: Date.now(),
  }
  await Promise.all([
    writeAtomic(paths.videos, serialize(library.videos)),
    writeAtomic(paths.favorites, serialize(library.favorites)),
    writeAtomic(paths.state, JSON.stringify(state, null, 2) + '\n'),
  ])
  library.state = state
  return state
}

// One writer per directory per process: sync + export may overlap in a turn.
const locks = new Map()

export async function withLibraryLock(dir, fn) {
  const previous = locks.get(dir) ?? Promise.resolve()
  let release
  const current = new Promise((resolve) => { release = resolve })
  const chained = previous.then(() => current)
  locks.set(dir, chained)
  await previous
  try {
    return await fn()
  } finally {
    release()
    if (locks.get(dir) === chained) locks.delete(dir)
  }
}

/** Filter + sort stored rows for query tools. */
export function queryRecords(rows, { keyword, from, to, limit = 20, order = 'desc', onlyWithText = false } = {}) {
  const needle = keyword ? String(keyword).toLowerCase() : null
  const time = (row) => row.createTime ?? row.collectTime ?? 0
  const filtered = rows.filter((row) => {
    if (onlyWithText && !row.highQualityText) return false
    const t = time(row)
    if (from && t < from) return false
    if (to && t >= to) return false
    if (needle) {
      const haystack = `${row.title ?? ''}\n${row.highQualityText ?? ''}\n${row.author ?? ''}`.toLowerCase()
      if (!haystack.includes(needle)) return false
    }
    return true
  })
  filtered.sort((a, b) => (order === 'asc' ? time(a) - time(b) : time(b) - time(a)))
  return { total: filtered.length, rows: filtered.slice(0, Math.max(0, limit)) }
}
