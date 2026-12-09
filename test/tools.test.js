/**
 * dsh-douyin — lib/tools.js unit tests (fake CLI runner).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { buildToolDefinitions } from '../lib/tools.js'

/** Build a remote whose runCli calls are answered by a scripted responder. */
function makeRemote(responder) {
  return {
    cliPath: '/bin/douyin-open-cli',
    env: {},
    execFileImpl: (cliPath, args, opts, cb) => {
      const reply = responder(args)
      if (reply.error) {
        const e = new Error(reply.error.message)
        e.code = reply.error.code
        e.stdout = reply.error.stdout ?? ''
        cb(e)
      } else {
        cb(null, JSON.stringify(reply.json), '')
      }
      return {}
    },
  }
}

function toolsOf(remote) {
  const defs = buildToolDefinitions(remote)
  const map = {}
  for (const def of defs) map[def.name] = def
  return map
}

test('douyin_auth_status: logged in', async () => {
  const remote = makeRemote(() => ({ json: { ok: true, data: { logged_in: true, open_id: 'oid_1', expires_at: 1800000000000, token_expired: false, scope_insufficient: false, missing_scopes: [] } } }))
  const out = await toolsOf(remote).douyin_auth_status.execute({})
  assert.equal(out.ok, true)
  assert.equal(out.loggedIn, true)
  assert.equal(out.openId, 'oid_1')
})

test('douyin_auth_status: error surfaces compactly', async () => {
  const remote = makeRemote(() => ({ json: { ok: false, data: null, error: { code: 'AUTH_REQUIRED', message: '需要重新授权' } } }))
  const out = await toolsOf(remote).douyin_auth_status.execute({})
  assert.equal(out.ok, false)
  assert.equal(out.code, 'AUTH_REQUIRED')
})

test('douyin_auth_login: begin pending returns qr path and embed text', async () => {
  const remote = makeRemote((args) => {
    assert.ok(args.includes('--begin'))
    return { json: { ok: true, data: { status: 'pending', qr_image_path: '/tmp/qr-1.png', expires_at: 1800000000000, expires_at_text: '17:32:46', retry_after_seconds: 2 } } }
  })
  const out = await toolsOf(remote).douyin_auth_login.execute({ step: 'begin' })
  assert.equal(out.pending, true)
  assert.equal(out.qrImagePath, '/tmp/qr-1.png')
  assert.ok(out.text.includes('![抖音登录二维码](/tmp/qr-1.png)'))
})

test('douyin_auth_login: begin success reuses existing session', async () => {
  const remote = makeRemote(() => ({ json: { ok: true, data: { status: 'success' } } }))
  const out = await toolsOf(remote).douyin_auth_login.execute({ step: 'begin' })
  assert.equal(out.loggedIn, true)
  assert.equal(out.pending, false)
  assert.ok(out.text.includes('复用'))
})

test('douyin_auth_login: complete passes --complete flag', async () => {
  const remote = makeRemote((args) => {
    assert.ok(args.includes('--complete'))
    assert.ok(!args.includes('--begin'))
    return { json: { ok: true, data: { status: 'success' } } }
  })
  const out = await toolsOf(remote).douyin_auth_login.execute({ step: 'complete' })
  assert.equal(out.loggedIn, true)
})

test('douyin_auth_login: complete triggers post-login sync', async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), 'dsh-douyin-tools-'))
  const calls = []
  const remote = {
    ...makeRemote((args) => {
      calls.push(`${args[0]} ${args[1] ?? ''}`)
      if (args[0] === 'auth' && args[1] === 'login') {
        assert.ok(args.includes('--complete'))
        return { json: { ok: true, data: { status: 'success' } } }
      }
      if (args[0] === 'video' && args[1] === 'list') {
        return { json: { ok: true, data: { data: { AwemeList: [], Cursor: 0, HasMore: false } } } }
      }
      if (args[0] === 'user' && args[1] === 'favorites') {
        return { json: { ok: true, data: { data: { AwemeList: [], Cursor: 0, HasMore: false } } } }
      }
      return { json: { ok: true, data: {} } }
    }),
    libraryDir: dir,
  }
  const out = await toolsOf(remote).douyin_auth_login.execute({ step: 'complete' })
  assert.equal(out.loggedIn, true)
  assert.ok(out.sync, 'login should refresh the library')
  assert.ok(calls.some((c) => c.startsWith('video list')), 'should page video list after login')
  assert.ok(calls.some((c) => c.startsWith('user favorites')), 'should page favorites after login')
  await fs.rm(dir, { recursive: true, force: true })
})

test('douyin_auth_login: force adds --force', async () => {
  const remote = makeRemote((args) => {
    assert.ok(args.includes('--force'))
    return { json: { ok: true, data: { status: 'pending', qr_image_path: '/tmp/qr-2.png', expires_at_text: 'now' } } }
  })
  await toolsOf(remote).douyin_auth_login.execute({ step: 'begin', force: true })
})

test('douyin_auth_logout: ok', async () => {
  const remote = makeRemote(() => ({ json: { ok: true, data: {} } }))
  const out = await toolsOf(remote).douyin_auth_logout.execute({})
  assert.equal(out.ok, true)
  assert.equal(out.loggedOut, true)
})

test('douyin_video_list: maps videos and cursor', async () => {
  const remote = makeRemote((args) => {
    assert.ok(args.includes('--count') && args.includes('10'))
    return { json: { ok: true, data: { cursor: 1650000000000, videos: [{ item_id: 42, title: '标题', cover: 'c', create_time: 1700000000000 }] } } }
  })
  const out = await toolsOf(remote).douyin_video_list.execute({ count: 10 })
  assert.equal(out.ok, true)
  assert.equal(out.cursor, 1650000000000)
  assert.equal(out.videos[0].id, '42')
  assert.equal(out.videos[0].title, '标题')
})

test('douyin_video_text: requires videoId and returns text', async () => {
  const remote = makeRemote((args) => {
    assert.ok(args.includes('--video-id') && args.includes('7'))
    return { json: { ok: true, data: { high_quality_text: '这段文案很关键' } } }
  })
  const out = await toolsOf(remote).douyin_video_text.execute({ videoId: 7 })
  assert.equal(out.ok, true)
  assert.equal(out.highQualityText, '这段文案很关键')
})

test('douyin_user_favorites: maps favorites', async () => {
  const remote = makeRemote(() => ({ json: { ok: true, data: { favorites: [{ item_id: 3, title: '收藏的作品' }] } } }))
  const out = await toolsOf(remote).douyin_user_favorites.execute({})
  assert.equal(out.ok, true)
  assert.equal(out.count, 1)
  assert.equal(out.favorites[0].title, '收藏的作品')
})

test('douyin_self_update: check-only by default', async () => {
  const remote = makeRemote((args) => {
    assert.ok(args.includes('--check'))
    assert.ok(!args.includes('--yes'))
    return { json: { ok: true, data: { update_available: false } } }
  })
  const out = await toolsOf(remote).douyin_self_update.execute({})
  assert.equal(out.ok, true)
  assert.deepEqual(out.data, { update_available: false })
})

test('lossless: NaN / undefined fields are cleaned', async () => {
  const remote = makeRemote(() => ({ json: { ok: true, data: { value: NaN, nested: { missing: undefined } } } }))
  const out = await toolsOf(remote).douyin_self_update.execute({})
  const serialized = JSON.parse(JSON.stringify(out))
  assert.equal(serialized.data.value, null)
  assert.ok(!('missing' in serialized.data.nested))
})
