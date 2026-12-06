/**
 * dsh-douyin — client half smoke test.
 *
 * Loads lib/client.js under a stubbed module loader, React and slot registry,
 * renders the settings page and the workbench overlay, and checks the panel is
 * wired to the `douyin/*` endpoints. No browser, no host.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const CLIENT = new URL('../lib/client.js', import.meta.url)

/* ── minimal React ──────────────────────────────────────────────────── */

const stateByType = new WeakMap()
let hookCtx = null

function createElement(type, props, ...kids) {
  return {
    type,
    props: props || {},
    kids: kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false && k !== true),
  }
}

const React = {
  createElement,
  useState(initial) {
    const cell = hookCtx.cells[hookCtx.i] ?? (hookCtx.cells[hookCtx.i] = { v: initial });
    hookCtx.i += 1;
    return [cell.v, (next) => { cell.v = typeof next === 'function' ? next(cell.v) : next }];
  },
  useEffect(fn) {
    const cell = hookCtx.cells[hookCtx.i] ?? (hookCtx.cells[hookCtx.i] = { ran: false });
    hookCtx.i += 1;
    if (!cell.ran) { cell.ran = true; cell.cleanup = fn(); }
    return () => {};
  },
  useCallback(fn) { hookCtx.i += 1; return fn; },
  useMemo(fn) { hookCtx.i += 1; return fn(); },
  useRef(v) { hookCtx.i += 1; return { current: v }; },
}

function renderNode(el) {
  if (el === null || el === undefined || typeof el !== 'object') return el
  if (Array.isArray(el)) return el.map(renderNode)
  if (typeof el.type === 'function') {
    let store = stateByType.get(el.type)
    if (!store) { store = { cells: [] }; stateByType.set(el.type, store) }
    const prev = hookCtx
    hookCtx = { cells: store.cells, i: 0 }
    let out
    try { out = el.type(el.props) } finally { hookCtx = prev }
    return renderNode(out)
  }
  return { ...el, kids: el.kids.map(renderNode) }
}

function textOf(node, acc = []) {
  if (node === null || node === undefined || node === false) return acc
  if (typeof node === 'string' || typeof node === 'number') { acc.push(String(node)); return acc }
  if (Array.isArray(node)) { node.forEach((n) => textOf(n, acc)); return acc }
  if (typeof node === 'object') node.kids.forEach((n) => textOf(n, acc))
  return acc
}

/* ── host stubs ─────────────────────────────────────────────────────── */

function loadClient() {
  let def = null
  const styles = []
  globalThis.window = {
    __ModuleLoader__: { load(d) { def = d } },
    addEventListener() {},
    removeEventListener() {},
    sessionStorage: { getItem() { return null }, setItem() {} },
  }
  globalThis.document = {
    head: { appendChild(el) { styles.push(el) } },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null },
    createElement() { return { dataset: {}, textContent: '' } },
    body: { appendChild() {}, removeChild() {} },
  }
  return { def: () => def, styles }
}

async function setup(rpc) {
  const { def } = loadClient()
  const code = await readFile(CLIENT, 'utf8')
  vm.runInThisContext(code, { filename: 'client.js' })
  const definition = def()
  assert.ok(definition, 'module loader received the client definition')
  assert.equal(definition.id, 'dsh-douyin')

  const module = definition.factory((name) => {
    if (name === 'react') return React
    throw new Error('unexpected require: ' + name)
  })

  const registrations = []
  const slots = {
    inject(_name, fn) { fn() },
    register(meta, comp) { registrations.push({ meta, comp }); return () => {} },
  }
  const connection = {
    rpc: { async call(channel, endpoint, payload) { return rpc(endpoint, payload) } },
  }
  const opened = []
  const layout = { selectPanel(id) { opened.push(id) } }
  const ctx = {
    get(name) {
      if (name === 'connection') return connection
      if (name === 'slots') return slots
      if (name === 'layout') return layout
      return undefined
    },
    effect(fn) { fn() },
  }
  module.apply(ctx)
  return { module, registrations, opened }
}

const okRpc = (endpoint) => {
  if (endpoint === 'douyin/status') {
    return { ok: true, value: { cli: { available: true }, auth: { loggedIn: true, openId: 'oid', missingScopes: [] }, library: { videoCount: 2, favoriteCount: 1, textCoverage: { rate: 0.5 }, dir: '/tmp/dy' } } }
  }
  if (endpoint === 'douyin/capabilities') {
    return { ok: true, value: { flags: { cliAvailable: true, libraryReady: true }, items: [
      { id: 'video_list', group: 'transport', name: '作品列表', tool: 'douyin_video_list', desc: 'd', needs: 'auth' },
      { id: 'library_stats', group: 'workbench', name: '节奏体检', tool: 'douyin_library_stats', desc: 'd', needs: 'library' },
    ] } }
  }
  if (endpoint === 'douyin/stats') {
    return { ok: true, value: { videoCount: 2, favoriteCount: 1, textCoverage: { rate: 0.5, withText: 1 }, span: { days: 30, longestGapDays: 9 }, months: [{ month: '2026-11', count: 2 }], topKeywords: [{ word: '露营', count: 2 }], topTags: [], synced: { lastVideoSyncAt: 1 } } }
  }
  if (endpoint === 'douyin/list') return { ok: true, value: { total: 0, rows: [] } }
  if (endpoint === 'douyin/recentExports') return { ok: true, value: { files: [] } }
  if (endpoint === 'douyin/loginBegin') return { ok: true, value: { ok: true, status: 'pending', pending: true, qrDataUrl: 'data:image/png;base64,AA==', expiresAtText: '12:00' } }
  return { ok: true, value: { ok: true } }
}

test('client: registers settings section, main panel, rail icon and sidebar entry', async () => {
  const { module, registrations } = await setup(okRpc)
  assert.deepEqual(module.inject, ['connection', 'slots', 'locale', 'layout'])
  const names = registrations.map((r) => r.meta.name)
  assert.deepEqual(names, ['settings.section', 'main', 'sidebar.panellist', 'sidebar.footer.action'])
  const main = registrations.find((r) => r.meta.name === 'main')
  assert.equal(main.meta.key, 'douyin-workbench')
  const rail = registrations.find((r) => r.meta.name === 'sidebar.panellist')
  assert.equal(rail.meta.id, main.meta.key, 'rail id must address the main panel')
  assert.equal(module.NS, 'settings.douyin')
})

test('client: settings page renders status cards and capabilities', async () => {
  const { registrations } = await setup(okRpc)
  const settings = registrations.find((r) => r.meta.name === 'settings.section')
  const first = textOf(renderNode(settings.comp({ t: undefined }))).join(' ')
  assert.ok(first.includes('加载中'), 'first paint is the loading copy')
  // state cells were filled by the resolved RPC; re-render reads them
  await new Promise((resolve) => setTimeout(resolve, 0))
  const text = textOf(renderNode(settings.comp({ t: undefined }))).join(' ')
  assert.ok(text.includes('抖音工作台'))
  assert.ok(text.includes('CLI'))
  assert.ok(text.includes('作品列表'), 'capability catalog rendered')
})

test('client: sidebar button opens the main workbench panel with all tabs', async () => {
  const { registrations, opened } = await setup(okRpc)
  const foot = registrations.find((r) => r.meta.name === 'sidebar.footer.action')
  const main = registrations.find((r) => r.meta.name === 'main')

  const footTree = renderNode(foot.comp({ wide: true }))
  const button = Array.isArray(footTree) ? footTree[0] : footTree
  assert.ok(button && button.props && typeof button.props.onClick === 'function')
  button.props.onClick()
  assert.deepEqual(opened, ['douyin-workbench'], 'footer button asks the host layout to open the panel')

  const panel = renderNode(main.comp({}))
  const text = textOf(panel).join(' ')
  assert.ok(text.includes('抖音工作台'))
  for (const tab of ['概览', '作品墙', '收藏', '文案', '导出']) {
    assert.ok(text.includes(tab), 'missing tab ' + tab)
  }
  const avatarBtn = JSON.stringify(panel).includes('dyx-avatar-btn')
  assert.ok(avatarBtn, 'account menu lives behind the avatar button')
})

test('client: panel tolerates a failing host without throwing', async () => {
  const failing = async () => ({ ok: false, error: { code: 'internal', message: 'boom' } })
  const { registrations } = await setup(failing)
  const main = registrations.find((r) => r.meta.name === 'main')
  const panel = renderNode(main.comp({}))
  assert.ok(textOf(panel).join(' ').includes('抖音工作台'))
})
