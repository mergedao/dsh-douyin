/**
 * dsh-douyin — lib/remote.js unit tests (fake ctx + fake CLI runner).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  installDouyinRemote, CAPABILITIES, douyinTypertContribution,
  listLibrary, exportLibraryFile, recentExportFiles, readQrDataUrl, fillMissingTexts,
} from '../lib/remote.js'
import { loadLibrary, saveLibrary, upsert } from '../lib/store.js'

function fakeExec(json) {
  return (cliPath, args, opts, cb) => cb(null, JSON.stringify(json), '')
}

function fakeCtx() {
  const claims = []
  const ctx = {
    reflect: { provide: () => {} },
    get: (s) => {
      if (s === 'typert') return { register: (contribution) => { claims.push(contribution); return () => {} } }
      return undefined
    },
    effect: () => {},
  }
  return { ctx, claims }
}

function controller(overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'douyin-lib-'))
  return {
    cliPath: '/bin/douyin-open-cli',
    env: {},
    timeoutMs: 10_000,
    libraryDir: dir,
    execFileImpl: overrides.execFileImpl ?? fakeExec({ ok: true, data: { logged_in: false, credential_status: 'missing', missing_scopes: [] } }),
  }
}

test('CAPABILITIES: 15 items in three groups', () => {
  assert.equal(CAPABILITIES.length, 15)
  assert.equal(CAPABILITIES.filter((i) => i.group === 'transport').length, 7)
  assert.equal(CAPABILITIES.filter((i) => i.group === 'workbench').length, 4)
  assert.equal(CAPABILITIES.filter((i) => i.group === 'porter').length, 4)
})

test('douyinTypertContribution: claims douyin/* endpoints on strict registry', () => {
  const contribution = douyinTypertContribution()
  assert.equal(contribution.package, 'dsh-douyin')
  assert.equal(contribution.face, 'host')
  const methods = contribution.invocations.map((i) => i.method).sort()
  assert.deepEqual(methods, [
    'capabilities', 'exportLibrary', 'fillText', 'list', 'loginBegin',
    'loginComplete', 'logout', 'porterDownload', 'porterInspect', 'porterJobs',
    'porterProbe', 'porterRender', 'profile', 'recentExports', 'stats', 'status', 'syncNow',
  ])
  assert.ok(contribution.invocations.every((i) => i.service === 'douyin' && i.namespace === 'douyin'))
})

test('installDouyinRemote: registers strict claim when ctx hosts typert', () => {
  const { ctx, claims } = fakeCtx()
  const service = installDouyinRemote(ctx, controller())
  assert.ok(service)
  assert.equal(claims.length, 1)
  assert.equal(claims[0].invocations[0].service, 'douyin')
})

test('installDouyinRemote: returns null without a real cordis ctx', () => {
  assert.equal(installDouyinRemote(undefined, controller()), null)
  assert.equal(installDouyinRemote({}, controller()), null)
})

test('remote.status: cli availability + auth + empty library', async () => {
  const { ctx } = fakeCtx()
  const service = installDouyinRemote(ctx, controller())
  const status = await service.status()
  assert.equal(status.cli.available, true)
  assert.equal(status.auth.loggedIn, false)
  assert.equal(status.auth.credentialStatus, 'missing')
  assert.deepEqual(status.library.textCoverage, { withText: 0, missing: 0, rate: 0 })
})

test('remote.status: auth error surfaces without throwing', async () => {
  const { ctx } = fakeCtx()
  const c = controller({ execFileImpl: (cliPath, args, opts, cb) => {
    const e = new Error('spawn ENOENT')
    e.code = 'ENOENT'
    cb(e, '', '')
  } })
  const service = installDouyinRemote(ctx, c)
  const status = await service.status()
  assert.equal(status.auth.error, 'ENOENT')
})

test('remote.status: cli missing reports CLI_MISSING auth error', async () => {
  const { ctx } = fakeCtx()
  const c = controller()
  c.cliPath = null
  const service = installDouyinRemote(ctx, c)
  const status = await service.status()
  assert.equal(status.cli.available, false)
  assert.equal(status.auth.error, 'CLI_MISSING')
})

test('remote.capabilities: flags reflect cli and library state', async () => {
  const { ctx } = fakeCtx()
  const service = installDouyinRemote(ctx, controller())
  const caps = await service.capabilities()
  assert.equal(caps.flags.cliAvailable, true)
  assert.equal(caps.flags.libraryReady, false)
  assert.equal(caps.items.length, 15)
})

test('remote.syncNow: cli missing returns error shape', async () => {
  const { ctx } = fakeCtx()
  const c = controller()
  c.cliPath = null
  const service = installDouyinRemote(ctx, c)
  const result = await service.syncNow({ scope: 'all' })
  assert.ok(result.error)
  assert.equal(result.error.code, 'CLI_MISSING')
})

test('remote.syncNow: empty pages still save state', async () => {
  const { ctx } = fakeCtx()
  const c = controller({
    execFileImpl: fakeExec({ ok: true, data: { cursor: null, videos: [] } }),
  })
  const service = installDouyinRemote(ctx, c)
  const result = await service.syncNow({ scope: 'videos', maxPages: 2 })
  assert.equal(result.ok, true)
  assert.ok(result.videos)
  assert.equal(result.counts.videos, 0)
})


async function withSeededLibrary(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'douyin-panel-'))
  try {
    const lib = await loadLibrary(dir)
    upsert(lib.videos, [
      { id: '101', title: '露营装备清单', createTime: 1764800000000, highQualityText: '#露营 帐篷怎么选' },
      { id: '102', title: '办公室好物', createTime: 1764900000000 },
      { id: '103', title: '露营雨天', createTime: 1765000000000 },
    ], 1000)
    upsert(lib.favorites, [{ id: '201', title: '收藏的露营视频', collectTime: 1764950000000, author: '阿野' }], 1000)
    await saveLibrary(lib)
    return await fn(dir, lib)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('listLibrary: filters, ordering, pagination, favorites', async () => {
  await withSeededLibrary(async (dir) => {
    const all = await listLibrary(dir, { limit: 10 })
    assert.equal(all.total, 3)
    assert.deepEqual(all.rows.map((r) => r.id), ['103', '102', '101'])

    const asc = await listLibrary(dir, { limit: 10, order: 'asc' })
    assert.deepEqual(asc.rows.map((r) => r.id), ['101', '102', '103'])

    const kw = await listLibrary(dir, { keyword: '露营', limit: 10 })
    assert.deepEqual(kw.rows.map((r) => r.id).sort(), ['101', '103'])

    assert.deepEqual((await listLibrary(dir, { onlyWithText: true })).rows.map((r) => r.id), ['101'])
    assert.deepEqual((await listLibrary(dir, { missingText: true })).rows.map((r) => r.id).sort(), ['102', '103'])

    const page = await listLibrary(dir, { limit: 1, offset: 1 })
    assert.equal(page.total, 3)
    assert.equal(page.rows[0].id, '102')

    const favs = await listLibrary(dir, { kind: 'favorites', keyword: '阿野' })
    assert.equal(favs.total, 1)
    assert.equal(favs.rows[0].id, '201')
  })
})

test('exportLibraryFile: markdown carries text, csv can drop it', async () => {
  await withSeededLibrary(async (dir) => {
    const md = await exportLibraryFile(dir, { format: 'markdown' })
    assert.equal(md.ok, true)
    assert.equal(md.count, 3)
    assert.ok(md.path.startsWith(join(dir, 'exports')))
    const text = await readFile(md.path, 'utf8')
    assert.ok(text.includes('露营装备清单'))
    assert.ok(text.includes('帐篷怎么选'))

    const csv = await exportLibraryFile(dir, { format: 'csv', includeText: false })
    const csvText = await readFile(csv.path, 'utf8')
    assert.ok(csvText.split('\n')[0].includes('标题'))
    assert.ok(!csvText.includes('帐篷怎么选'))
  })
})

test('recentExportFiles: newest first, ignores non-export files', async () => {
  await withSeededLibrary(async (dir) => {
    await mkdir(join(dir, 'exports'), { recursive: true })
    await writeFile(join(dir, 'exports', 'a.md'), '# a\n')
    await writeFile(join(dir, 'exports', 'ignore.txt'), 'x')
    const res = await recentExportFiles(dir)
    assert.equal(res.files.length, 1)
    assert.equal(res.files[0].name, 'a.md')
  })
})

test('readQrDataUrl: inlines png bytes, tolerates missing input', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'douyin-qr-'))
  try {
    const png = join(dir, 'qr.png')
    await writeFile(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const url = await readQrDataUrl(png)
    assert.ok(url.startsWith('data:image/png;base64,'))
    assert.equal(await readQrDataUrl(join(dir, 'none.png')), null)
    assert.equal(await readQrDataUrl(null), null)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('fillMissingTexts: fills, records failures, caps batch', async () => {
  await withSeededLibrary(async (dir) => {
    const lib = await loadLibrary(dir)
    const calls = []
    const cli = async (args) => {
      const id = args[args.indexOf('--video-id') + 1]
      calls.push(id)
      if (id === '103') return { ok: true, data: { high_quality_text: '雨天露营的完整文案' } }
      return { ok: false, error: { code: 'ITEM_NOT_AVAILABLE', message: '不可用' } }
    }
    const res = await fillMissingTexts(cli, lib, 10)
    assert.equal(res.requested, 2)
    assert.equal(res.filled, 1)
    assert.deepEqual(calls.sort(), ['102', '103'])
    assert.equal(lib.videos.get('103').highQualityText, '雨天露营的完整文案')
    assert.equal(res.failed[0].code, 'ITEM_NOT_AVAILABLE')

    const capped = await fillMissingTexts(cli, lib, 1)
    assert.equal(capped.requested, 1)
  })
})
