/**
 * dsh-douyin — library layer tests (normalize / store / paging / stats / export).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { normalizeVideoList, normalizeFavoriteList, normalizeVideo } from '../lib/normalize.js'
import { loadLibrary, saveLibrary, upsert, queryRecords } from '../lib/store.js'
import { walkPages } from '../lib/sync.js'
import { libraryStats, extractKeywords, extractTags } from '../lib/analyze.js'
import { toCsv, toMarkdown } from '../lib/export.js'
import { buildToolDefinitions } from '../lib/tools.js'

async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-douyin-test-'))
  try {
    return await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function toolsOf(remote) {
  const map = {}
  for (const def of buildToolDefinitions(remote)) map[def.name] = def
  return map
}

/** Fake CLI: pages keyed by --max-time, plus video text replies. */
function fakeRemote(dir, { pages = {}, texts = {} } = {}) {
  return {
    cliPath: '/bin/douyin-open-cli',
    env: {},
    libraryDir: dir,
    execFileImpl: (cliPath, args, opts, cb) => {
      if (args[0] === 'video' && args[1] === 'text') {
        const id = args[args.indexOf('--video-id') + 1]
        const text = texts[id]
        cb(null, JSON.stringify(text ? { ok: true, data: { high_quality_text: text } } : { ok: false, error: { code: 'NOT_AVAILABLE', message: 'no text' } }), '')
        return {}
      }
      const maxTime = Number(args[args.indexOf('--max-time') + 1])
      const page = pages[maxTime] ?? { list: [], cursor: null }
      cb(null, JSON.stringify({ ok: true, data: page }), '')
      return {}
    },
  }
}

test('normalize: ids stay strings, seconds become milliseconds, alt keys accepted', () => {
  const { videos } = normalizeVideoList({
    videos: [
      { item_id: '7412345678901234567', desc: '标题A', create_time: 1700000000 },
      { aweme_id: 42, title: '标题B', create_time: 1700000000000, high_quality_text: ' 文案 ' },
    ],
  })
  assert.equal(videos.length, 2)
  assert.equal(videos[0].id, '7412345678901234567')
  assert.equal(videos[0].createTime, 1700000000000)
  assert.equal(videos[0].title, '标题A')
  assert.equal(videos[1].id, '42')
  assert.equal(videos[1].highQualityText, '文案')
})

test('normalize: arrays under list/items and cursor aliases', () => {
  const page = normalizeVideoList({ list: [{ item_id: 1 }], next_max_time: '1650000000000' })
  assert.equal(page.videos.length, 1)
  assert.equal(page.cursor, 1650000000000)
  const empty = normalizeVideoList(null)
  assert.deepEqual(empty, { videos: [], cursor: null })
  const favs = normalizeFavoriteList({ data: [{ item_id: 9, collect_time: 1700000000000, nickname: '作者' }] })
  assert.equal(favs.favorites[0].author, '作者')
})

test('normalize: favorite microsecond timestamps land in milliseconds', () => {
  const { favorites } = normalizeFavoriteList({ favorites: [{ item_id: '5', collect_time: 1765000000000000 }] })
  assert.equal(favorites[0].collectTime, 1765000000000)
})

test('store: upsert dedupes, keeps firstSeenAt, never erases with null', async () => {
  await withTempDir(async (dir) => {
    const library = await loadLibrary(dir)
    upsert(library.videos, [{ id: '1', title: '旧标题', createTime: 100 }], 1000)
    upsert(library.videos, [{ id: '1', title: null, highQualityText: '补充文案' }], 2000)
    const row = library.videos.get('1')
    assert.equal(row.title, '旧标题')
    assert.equal(row.highQualityText, '补充文案')
    assert.equal(row.firstSeenAt, 1000)
    assert.equal(row.lastSeenAt, 2000)

    await saveLibrary(library)
    const reloaded = await loadLibrary(dir)
    assert.equal(reloaded.videos.size, 1)
    assert.equal(reloaded.videos.get('1').highQualityText, '补充文案')

    const stateText = await readFile(join(dir, 'state.json'), 'utf8')
    assert.equal(JSON.parse(stateText).videoCount, 1)
  })
})

test('store: query filters by keyword, time and text coverage', () => {
  const rows = [
    { id: '1', title: '露营装备', createTime: 300, highQualityText: '帐篷怎么选' },
    { id: '2', title: '办公室好物', createTime: 200 },
    { id: '3', title: '露营夜话', createTime: 100 },
  ]
  const all = queryRecords(rows, { limit: 10 })
  assert.equal(all.total, 3)
  assert.deepEqual(all.rows.map((r) => r.id), ['1', '2', '3'])
  const asc = queryRecords(rows, { limit: 10, order: 'asc' })
  assert.deepEqual(asc.rows.map((r) => r.id), ['3', '2', '1'])
  const kw = queryRecords(rows, { keyword: '露营', limit: 10 })
  assert.equal(kw.total, 2)
  const ranged = queryRecords(rows, { from: 150, to: 250, limit: 10 })
  assert.deepEqual(ranged.rows.map((r) => r.id), ['2'])
  const withText = queryRecords(rows, { onlyWithText: true, limit: 10 })
  assert.deepEqual(withText.rows.map((r) => r.id), ['1'])
})

test('sync: walks pages with a fixed lower bound and rejects stalled cursors', async () => {
  const seen = []
  const run = await walkPages({
    fetchPage: async (q) => {
      seen.push(q)
      const table = {
        1000: { items: [{ createTime: 900 }, { createTime: 800 }], cursor: 800 },
        800: { items: [{ createTime: 700 }], cursor: 700 },
        700: { items: [], cursor: null },
      }
      return { ok: true, data: table[q.maxTime] }
    },
    normalize: (data) => ({ items: data.items, cursor: data.cursor }),
    minTime: 500,
    maxTime: 1000,
    maxPages: 10,
  })
  assert.equal(run.ok, true)
  assert.equal(run.pages, 3)
  assert.equal(run.scanned, 3)
  assert.equal(run.stoppedReason, 'no-cursor')
  assert.deepEqual(seen.map((q) => q.maxTime), [1000, 800, 700])
  assert.ok(seen.every((q) => q.minTime === 500))

  const stalled = await walkPages({
    fetchPage: async () => ({ ok: true, data: { items: [{ createTime: 900 }], cursor: 999 } }),
    normalize: (data) => ({ items: data.items, cursor: data.cursor }),
    minTime: 0,
    maxTime: 1000,
  })
  assert.equal(stalled.stoppedReason, 'stalled')
  assert.equal(stalled.pages, 2)
})

test('sync: API error stops the walk with its code', async () => {
  const run = await walkPages({
    fetchPage: async () => ({ ok: false, error: { code: 'AUTH_REQUIRED', message: '需要授权' } }),
    normalize: () => ({ items: [], cursor: null }),
    maxTime: 1000,
  })
  assert.equal(run.ok, false)
  assert.equal(run.error.code, 'AUTH_REQUIRED')
  assert.equal(run.pages, 0)
})

test('analyze: months, gaps, coverage, keywords and tags', () => {
  const stats = libraryStats({
    videos: [
      { id: '1', title: '露营装备清单', createTime: Date.UTC(2026, 9, 1), highQualityText: '#露营 帐篷和睡袋怎么选' },
      { id: '2', title: '露营雨天怎么过', createTime: Date.UTC(2026, 9, 20) },
      { id: '3', title: '办公室好物', createTime: Date.UTC(2026, 10, 30) },
    ],
    favorites: [{ id: '9' }],
  })
  assert.equal(stats.videoCount, 3)
  assert.equal(stats.favoriteCount, 1)
  assert.equal(stats.textCoverage.withText, 1)
  assert.equal(stats.textCoverage.rate, 0.333)
  assert.deepEqual(stats.months, [{ month: '2026-10', count: 2 }, { month: '2026-11', count: 1 }])
  assert.ok(stats.span.longestGapDays >= 40)
  assert.ok(stats.topKeywords.some((k) => k.word === '露营'))
  assert.deepEqual(stats.topTags[0], { tag: '露营', count: 1 })
})

test('analyze: keywords ignore stop words and single characters', () => {
  const words = extractKeywords(['我们这个可以怎么露营露营装备'], { limit: 10, minCount: 1 })
  assert.ok(!words.some((w) => w.word === '我们'))
  assert.ok(words.some((w) => w.word === '露营'))
  assert.ok(extractTags(['#露营 #露营 #好物'])[0].count === 2)
})

test('export: csv escapes, markdown carries text, json stays clean', () => {
  const rows = [{ id: '1', title: '含,逗号"引号', createTime: 1700000000000, highQualityText: '文案\n第二行' }]
  const csv = toCsv(rows)
  assert.ok(csv.split('\n')[0].includes('标题'))
  assert.ok(csv.includes('"含,逗号""引号"'))
  const md = toMarkdown(rows, { kind: 'videos' })
  assert.ok(md.includes('含,逗号"引号'))
  assert.ok(md.includes('item_id: 1'))
  assert.ok(md.includes('文案\n第二行'))
})

test('tools: library_sync pages into the store, then query/stats/export read it', async () => {
  await withTempDir(async (dir) => {
    const remote = fakeRemote(dir, {
      pages: {
        1000: { list: [{ item_id: '11', desc: '露营上', create_time: 900 }, { item_id: '12', desc: '露营下', create_time: 800 }], cursor: 800 },
        800: { list: [], cursor: null },
      },
      texts: { 12: '第二期的完整文案' },
    })
    const tools = toolsOf(remote)

    const synced = await tools.douyin_library_sync.execute({ scope: 'videos', maxPages: 5, maxTime: 1000, withText: true, textLimit: 5 })
    assert.equal(synced.ok, true)
    assert.equal(synced.videos.added, 2)
    assert.equal(synced.counts.videos, 2)
    assert.equal(synced.text.filled, 1)

    const second = await tools.douyin_library_sync.execute({ scope: 'videos', maxPages: 5, maxTime: 1000 })
    assert.equal(second.videos.added, 0)
    assert.equal(second.videos.updated, 0)
    assert.equal(second.counts.videos, 2)

    const queried = await tools.douyin_library_query.execute({ keyword: '露营', limit: 5 })
    assert.equal(queried.total, 2)
    assert.equal(queried.rows.find((r) => r.id === '12').highQualityText, '第二期的完整文案')

    const stats = await tools.douyin_library_stats.execute({})
    assert.equal(stats.videoCount, 2)
    assert.ok(stats.synced.lastVideoSyncAt > 0)

    const exported = await tools.douyin_library_export.execute({ format: 'markdown' })
    assert.equal(exported.ok, true)
    assert.ok(exported.path.endsWith('.md'))
    const text = await readFile(exported.path, 'utf8')
    assert.ok(text.includes('露营上'))
    assert.ok(text.includes('第二期的完整文案'))
  })
})

test('tools: sync surfaces auth errors without inventing data', async () => {
  await withTempDir(async (dir) => {
    const remote = {
      cliPath: '/bin/douyin-open-cli',
      env: {},
      libraryDir: dir,
      execFileImpl: (cliPath, args, opts, cb) => {
        cb(null, JSON.stringify({ ok: false, error: { code: 'AUTH_REQUIRED', message: '需要重新授权' } }), '')
        return {}
      },
    }
    const out = await toolsOf(remote).douyin_library_sync.execute({ scope: 'videos' })
    assert.equal(out.ok, false)
    assert.equal(out.code, 'AUTH_REQUIRED')
  })
})
