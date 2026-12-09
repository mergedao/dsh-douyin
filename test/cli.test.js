/**
 * dsh-douyin — lib/cli.js unit tests (fake execFile, no real CLI).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseJson, runCli, resolveCliPath } from '../lib/cli.js'

/** Fake execFile: returns canned stdout or raises a Node-style error. */
function fakeExec(stdout, err = null) {
  return (cliPath, args, opts, cb) => {
    if (err) {
      const e = new Error(err.message)
      e.code = err.code
      e.stdout = err.stdout ?? ''
      e.stderr = err.stderr ?? ''
      cb(e)
      return {}
    }
    cb(null, stdout, '')
    return {}
  }
}

test('parseJson: clean object', () => {
  assert.deepEqual(parseJson('{"ok":true,"data":{}}'), { ok: true, data: {} })
})

test('parseJson: leading noise tolerated (last JSON chunk)', () => {
  const text = 'some log line\n{"ok":true,"data":{"x":1}}\n'
  assert.deepEqual(parseJson(text), { ok: true, data: { x: 1 } })
})

test('parseJson: garbage returns null', () => {
  assert.equal(parseJson('not json at all'), null)
  assert.equal(parseJson(''), null)
})

test('runCli: ok result surfaces data', async () => {
  const result = await runCli({
    cliPath: '/bin/fake',
    args: ['video', 'list'],
    execFileImpl: fakeExec(JSON.stringify({ ok: true, data: { cursor: 'c1', videos: [{ item_id: 1 }] } })),
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.data, { cursor: 'c1', videos: [{ item_id: 1 }] })
  assert.equal(result.error, null)
})

test('runCli: ok=false keeps server data and normalizes error', async () => {
  const result = await runCli({
    cliPath: '/bin/fake',
    args: ['video', 'text', '--video-id', '9'],
    execFileImpl: fakeExec(JSON.stringify({ ok: false, data: { item_id: '9' }, error: { code: 'ITEM_NOT_AVAILABLE', message: 'item_id not available' }, log_id: 'L1' })),
  })
  assert.equal(result.ok, false)
  assert.deepEqual(result.data, { item_id: '9' })
  assert.equal(result.error.code, 'ITEM_NOT_AVAILABLE')
  assert.equal(result.error.logId, 'L1')
})

test('runCli: spawn error (binary missing) maps to CLI_ERROR', async () => {
  const result = await runCli({
    cliPath: '/nonexistent/douyin-open-cli',
    args: ['auth', 'status'],
    execFileImpl: fakeExec('', { code: 'ENOENT', message: 'spawn ENOENT' }),
  })
  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'ENOENT')
})

test('runCli: non-JSON stdout maps to CLI_NON_JSON', async () => {
  const result = await runCli({
    cliPath: '/bin/fake',
    args: ['self', 'update', '--check'],
    execFileImpl: fakeExec('binary output noise'),
  })
  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'CLI_NON_JSON')
})

test('resolveCliPath: configured path wins', async () => {
  assert.equal(await resolveCliPath('/custom/douyin-open-cli'), '/custom/douyin-open-cli')
})

test('resolveCliPath: no candidate -> bare fallback, never null', async () => {
  const oldPath = process.env.PATH
  process.env.PATH = '/nonexistent-xyz'
  try {
    // Fallback dirs (~/.local/bin, Homebrew) are probed even off PATH, so on
    // this machine the real binary resolves; on a bare machine it degrades to
    // the bare command name instead of null (which crashed execFile).
    const resolved = await resolveCliPath('')
    assert.ok(resolved, 'must not be null')
    assert.equal(typeof resolved, 'string')
  } finally {
    process.env.PATH = oldPath
  }
})
