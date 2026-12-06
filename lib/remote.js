/**
 * dsh-douyin — host Remote namespace `douyin`, the data channel for the
 * workbench panel. The browser half calls
 * `connection.rpc.call('/api', 'douyin/<method>', …)`; methods return plain
 * JSON only, business failures are `{ error }` return values (the panel's
 * error-display path), never thrown errors.
 *
 * Method surface:
 *  - status          — CLI availability + live auth status + library counters
 *  - capabilities    — the CLI/workbench capability catalog
 *  - syncNow         — one incremental library sync pass
 *  - stats           — full content-side stats (months, keywords, tags)
 *  - list            — paged, filtered library rows (videos or favorites)
 *  - exportLibrary   — write md/csv/json into exports/ and return the path
 *  - recentExports   — the newest export files
 *  - loginBegin / loginComplete / logout — auth, with the QR as a data URL
 *  - fillText        — backfill high_quality_text for missing videos
 *
 * The library/file helpers are module-level functions so they can be tested
 * without a Cordis context; the Remote class is a thin wire wrapper.
 *
 * @module lib/remote.js
 */

import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { runCli } from './cli.js'
import { normalizeVideoList, normalizeFavoriteList } from './normalize.js'
import { loadLibrary, saveLibrary, upsert, withLibraryLock } from './store.js'
import { walkPages } from './sync.js'
import { libraryStats } from './analyze.js'
import { renderExport } from './export.js'
import { probeTools, probeToolsCached, inspectSource, startDownload, startRender, listJobs, porterRoot } from './porter.js'

/**
 * The typert protocol is a peer dependency provided by the host. Import it
 * defensively: without it the panel has no wire, but the tools still work.
 */
let protocol = null
try {
  protocol = await import('@deepseek-ai/dsh-typert-protocol')
} catch {
  protocol = null
}

const ServiceBase = protocol?.TypertRemoteService ?? class { constructor(ctx, name) { this.ctx = ctx; this.name = name } }
const RemoteMark = protocol?.Remote ?? (() => () => {})

/** Every method takes one `request` wire field; no-param methods ignore it. */
const DOUYIN_REMOTE_METHODS = [
  'status', 'profile', 'capabilities', 'syncNow',
  'stats', 'list', 'exportLibrary', 'recentExports',
  'loginBegin', 'loginComplete', 'logout', 'fillText',
  'porterProbe', 'porterInspect', 'porterDownload', 'porterRender', 'porterJobs',
]

/** Apply one `@Remote(method)` marker without decorator syntax. */
function markRemoteMethod(prototype, method) {
  if (!protocol) return
  const decorator = RemoteMark(method)
  decorator(undefined, {
    name: method,
    private: false,
    static: false,
    addInitializer(fn) { fn.call(Object.create(prototype)); },
  })
}

/**
 * The capability catalog the workbench renders. Two groups:
 *  - transport: what the official douyin-open-cli itself provides
 *  - workbench: the local library layer dsh-douyin adds on top
 */
export const CAPABILITIES = [
  { id: 'auth_login', group: 'transport', name: '扫码登录', tool: 'douyin_auth_login', desc: '抖音 App 扫码授权，申请全部默认 scope；两段式 begin/complete。', needs: 'none' },
  { id: 'auth_status', group: 'transport', name: '登录状态', tool: 'douyin_auth_status', desc: '登录态、open_id、票据过期时间、还缺哪些授权 scope。', needs: 'none' },
  { id: 'auth_logout', group: 'transport', name: '退出登录', tool: 'douyin_auth_logout', desc: '删除本地登录态（副作用，需用户明确要求）。', needs: 'auth' },
  { id: 'video_list', group: 'transport', name: '作品列表', tool: 'douyin_video_list', desc: '自己的发布作品，单页 ≤30，Cursor 续页，时间范围过滤。', needs: 'auth' },
  { id: 'video_text', group: 'transport', name: '作品文本', tool: 'douyin_video_text', desc: '单作品高质文本（搜索侧文案，不是视频文件）。', needs: 'auth' },
  { id: 'user_favorites', group: 'transport', name: '收藏作品', tool: 'douyin_user_favorites', desc: '收藏的作品，注意 µs 时间口径。', needs: 'auth' },
  { id: 'self_update', group: 'transport', name: 'CLI 更新', tool: 'douyin_self_update', desc: '检查/升级 douyin-open-cli（每 24h 自动检测）。', needs: 'none' },
  { id: 'library_sync', group: 'workbench', name: '增量建库', tool: 'douyin_library_sync', desc: '作品/收藏翻页入库，按 item_id 去重，可选批量补文案。', needs: 'auth' },
  { id: 'library_query', group: 'workbench', name: '内容检索', tool: 'douyin_library_query', desc: '关键词 / 时间 / 有无文案过滤，纯本地毫秒级。', needs: 'library' },
  { id: 'library_stats', group: 'workbench', name: '节奏体检', tool: 'douyin_library_stats', desc: '月度节奏、最长空档、文案覆盖率、高频词、话题标签。', needs: 'library' },
  { id: 'library_export', group: 'workbench', name: '选题导出', tool: 'douyin_library_export', desc: '导出 Markdown 选题库 / CSV / JSON 到 exports/。', needs: 'library' },
  { id: 'port_probe', group: 'porter', name: '依赖体检', tool: 'douyin_porter_probe', desc: '检查 yt-dlp / ffmpeg 是否可用，搬运链路能不能跑。', needs: 'none' },
  { id: 'port_inspect', group: 'porter', name: '源解析', tool: 'douyin_porter_inspect', desc: '读 YouTube / TikTok / X 视频的标题、作者、时长、封面（不下载）。', needs: 'ytdlp' },
  { id: 'port_download', group: 'porter', name: '源下载', tool: 'douyin_porter_download', desc: '把源视频拉进 job 目录，保留原画质 mp4。', needs: 'ytdlp' },
  { id: 'port_render', group: 'porter', name: '竖屏成片', tool: 'douyin_porter_render', desc: 'ffmpeg 生成 1080×1920 成片：原比例居中 + 模糊背景补边。', needs: 'ffmpeg' },
]

const EXPORT_FORMATS = new Set(['markdown', 'csv', 'json'])

function businessError(code, message) {
  return { error: { code, message } }
}

function timeOf(row) {
  return row?.createTime ?? row?.collectTime ?? 0
}

/* ══════════════════════════════════════════════════════════════════════
 * Pure library helpers (no Cordis, no wire)
 * ══════════════════════════════════════════════════════════════════════ */

/** Paged, filtered rows for the video wall / favorites list. */
export function listLibrary(dir, request) {
  const r = request && typeof request === 'object' ? request : {}
  return loadLibrary(dir).then((lib) => {
    const kind = r.kind === 'favorites' ? 'favorites' : 'videos'
    const rows = [...(kind === 'favorites' ? lib.favorites.values() : lib.videos.values())]
    const needle = typeof r.keyword === 'string' && r.keyword.trim() ? r.keyword.trim().toLowerCase() : null
    const filtered = rows.filter((row) => {
      if (r.onlyWithText && !row.highQualityText) return false
      if (r.missingText && row.highQualityText) return false
      if (Number.isFinite(r.from) && timeOf(row) < r.from) return false
      if (Number.isFinite(r.to) && timeOf(row) >= r.to) return false
      if (needle) {
        const hay = `${row.title ?? ''}\n${row.highQualityText ?? ''}\n${row.author ?? ''}`.toLowerCase()
        if (!hay.includes(needle)) return false
      }
      return true
    })
    filtered.sort((a, b) => (r.order === 'asc' ? timeOf(a) - timeOf(b) : timeOf(b) - timeOf(a)))
    const offset = Math.max(0, Number(r.offset) || 0)
    const limit = Math.min(100, Math.max(1, Number(r.limit) || 24))
    return {
      kind,
      total: filtered.length,
      offset,
      limit,
      rows: filtered.slice(offset, offset + limit),
    }
  })
}

/** Write md/csv/json into exports/ and return the absolute path. */
export async function exportLibraryFile(dir, request) {
  const r = request && typeof request === 'object' ? request : {}
  const kind = r.kind === 'favorites' ? 'favorites' : 'videos'
  const format = EXPORT_FORMATS.has(r.format) ? r.format : 'markdown'
  const includeText = r.includeText !== false
  return withLibraryLock(dir, async () => {
    const lib = await loadLibrary(dir)
    const rows = [...(kind === 'favorites' ? lib.favorites.values() : lib.videos.values())]
      .filter((row) => {
        if (Number.isFinite(r.from) && timeOf(row) < r.from) return false
        if (Number.isFinite(r.to) && timeOf(row) >= r.to) return false
        return true
      })
      .sort((a, b) => timeOf(b) - timeOf(a))
    const rendered = renderExport(rows, { format, kind, includeText, title: r.title })
    const exportsDir = join(dir, 'exports')
    await fs.mkdir(exportsDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const path = join(exportsDir, `douyin-${kind}-${stamp}.${rendered.extension}`)
    await fs.writeFile(path, rendered.text, 'utf8')
    return { ok: true, path, kind, format, count: rows.length, bytes: Buffer.byteLength(rendered.text, 'utf8') }
  })
}

/** Newest export artifacts, for the export tab's history list. */
export async function recentExportFiles(dir) {
  const exportsDir = join(dir, 'exports')
  let names
  try {
    names = await fs.readdir(exportsDir)
  } catch {
    return { dir: exportsDir, files: [] }
  }
  const files = []
  for (const name of names) {
    if (!/\.(md|csv|json)$/.test(name)) continue
    try {
      const st = await fs.stat(join(exportsDir, name))
      files.push({ name, path: join(exportsDir, name), bytes: st.size, mtime: st.mtimeMs })
    } catch { /* vanished */ }
  }
  files.sort((a, b) => b.mtime - a.mtime)
  return { dir: exportsDir, files: files.slice(0, 12) }
}

/** Read the CLI's QR PNG as an inline data URL (the browser cannot read paths). */
export async function readQrDataUrl(qrPath) {
  if (!qrPath) return null
  try {
    const buf = await fs.readFile(qrPath)
    if (buf.length > 4 * 1024 * 1024) return null
    return `data:image/png;base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

/**
 * Backfill missing high-quality text, newest first, serially and capped.
 * `cli(args, timeoutMs)` must be the resolved-install runner.
 */
export async function fillMissingTexts(cli, library, textLimit, now = Date.now()) {
  const limit = Math.min(50, Math.max(1, Number(textLimit) || 10))
  const missing = [...library.videos.values()]
    .filter((row) => !row.highQualityText && row.id)
    .sort((a, b) => (b.createTime ?? 0) - (a.createTime ?? 0))
    .slice(0, limit)
  const filled = []
  const failed = []
  for (const video of missing) {
    const reply = await cli(['video', 'text', '--video-id', String(video.id)], 30_000)
    const body = reply.ok ? (reply.data?.data ?? reply.data ?? null) : null
    const raw = body ? (body.high_quality_text ?? body.text ?? null) : null
    const text = typeof raw === 'string' ? raw.trim() : null
    if (text) {
      upsert(library.videos, [{ id: video.id, highQualityText: String(text) }], now)
      filled.push(video.id)
    } else {
      failed.push({ id: video.id, code: reply.error?.code ?? 'NO_TEXT' })
    }
  }
  return { requested: missing.length, filled: filled.length, failed }
}

/* ══════════════════════════════════════════════════════════════════════
 * Remote service
 * ══════════════════════════════════════════════════════════════════════ */

class DouyinRemote extends ServiceBase {
  constructor(ctx, controller) {
    super(ctx, 'douyin')
    this.controller = controller
  }

  /**
   * Broadcast a library change. Chat tools and the web panel share the same
   * store, so an open panel can refresh instead of polling.
   */
  notify(reason, detail) {
    try {
      if (typeof this.ctx.emit === 'function') this.ctx.emit('douyin/changed', { reason, at: Date.now(), ...detail });
    } catch (err) { /* host without an event bus */ }
  }

  /** Run one CLI command through the controller's single resolved install. */
  async cli(args, timeoutMs = 20_000) {
    const c = this.controller
    return runCli({ cliPath: c.cliPath, args, env: c.env, timeoutMs: timeoutMs ?? c.timeoutMs, execFileImpl: c.execFileImpl })
  }

  /** CLI availability + live auth status + local library stats. */
  async status() {
    const porter = await probeToolsCached().catch(() => null)
    const c = this.controller
    this.cachedAuth = this.cachedAuth ?? null
    const cliInfo = { available: Boolean(c.cliPath), path: c.cliPath ?? null }

    let auth
    if (c.cliPath) {
      const r = await this.cli(['auth', 'status'], 15_000)
      if (r.ok && r.data) this.cachedAuth = r.data.data ?? r.data
      if (r.ok && r.data) {
        auth = {
          loggedIn: Boolean(r.data.logged_in),
          credentialStatus: r.data.credential_status ?? null,
          openId: r.data.open_id ?? null,
          expiresAt: r.data.expires_at ?? null,
          tokenExpired: Boolean(r.data.token_expired),
          missingScopes: Array.isArray(r.data.missing_scopes) ? r.data.missing_scopes : [],
          reauthorizationRequired: Boolean(r.data.reauthorization_required),
        }
      } else {
        auth = { error: r.error?.code ?? 'AUTH_STATUS_FAILED', message: r.error?.message ?? null }
      }
    } else {
      auth = { error: 'CLI_MISSING', message: 'douyin-open-cli 未安装或未找到' }
    }

    let library
    try {
      const lib = await loadLibrary(c.libraryDir)
      const stats = libraryStats(lib)
      library = {
        dir: c.libraryDir,
        videoCount: stats.videoCount,
        favoriteCount: stats.favoriteCount,
        textCoverage: stats.textCoverage,
        span: stats.span,
        months: stats.months,
        lastVideoSyncAt: lib.state.lastVideoSyncAt ?? null,
        lastFavoriteSyncAt: lib.state.lastFavoriteSyncAt ?? null,
      }
    } catch (err) {
      library = { error: String(err?.message ?? err), dir: c.libraryDir }
    }

    return { cli: cliInfo, auth, library, porter: { ...(porter ?? {}), dir: porterRoot(c.libraryDir) } }
  }

  /** The capability catalog, with live flags (cli present / library exists). */
  /** Lightweight account card: nickname comes from the library authors, no extra API. */
  async profile() {
    const lib = await loadLibrary(this.controller.libraryDir)
    let nickname = null
    let shortId = null
    for (const row of lib.videos.values()) {
      if (row.author) { nickname = row.author; break }
    }
    const auth = this.cachedAuth ?? null
    return {
      nickname,
      shortId,
      openId: auth && auth.open_id ? String(auth.open_id) : null,
      avatarUrl: null,
      loggedIn: Boolean(auth && auth.logged_in),
    }
  }

  async capabilities() {
    const c = this.controller
    const lib = await loadLibrary(c.libraryDir).catch(() => null)
    const flags = {
      cliAvailable: Boolean(c.cliPath),
      libraryReady: Boolean(lib && (lib.videos.size > 0 || lib.favorites.size > 0)),
      videoCount: lib?.videos.size ?? 0,
      favoriteCount: lib?.favorites.size ?? 0,
    }
    return { flags, items: CAPABILITIES }
  }

  /** Full content-side stats for the overview tab. */
  async stats() {
    const c = this.controller
    const lib = await loadLibrary(c.libraryDir)
    return {
      libraryDir: c.libraryDir,
      ...libraryStats(lib),
      synced: {
        lastVideoSyncAt: lib.state.lastVideoSyncAt ?? null,
        lastFavoriteSyncAt: lib.state.lastFavoriteSyncAt ?? null,
      },
    }
  }

  async list(request) {
    return listLibrary(this.controller.libraryDir, request)
  }

  /** One incremental sync pass; mirrors douyin_library_sync's semantics. */
  async syncNow(request = {}) {
    const c = this.controller
    if (!c.cliPath) return businessError('CLI_MISSING', 'douyin-open-cli 未安装或未找到')
    const scope = request.scope ?? 'all'
    const now = Date.now()
    return withLibraryLock(c.libraryDir, async () => {
      const library = await loadLibrary(c.libraryDir)
      const summary = { ok: true, libraryDir: c.libraryDir, scope, videos: null, favorites: null }

      if (scope === 'videos' || scope === 'all') {
        const run = await this.pageList({
          command: ['video', 'list'],
          normalize: normalizeVideoList,
          maxPages: Math.min(50, Math.max(1, Number(request.maxPages) || 20)),
          onPage: (items) => {
            const { added, updated } = upsert(library.videos, items, now)
            summary.videos = (summary.videos ?? { added: 0, updated: 0, scanned: 0 })
            summary.videos.added += added
            summary.videos.updated += updated
            summary.videos.scanned += items.length
          },
        })
        if (!run.ok) {
          await saveLibrary(library)
          return businessError(run.error?.code ?? 'LIBRARY_SYNC_FAILED', run.error?.message ?? '作品同步失败')
        }
        summary.videos = { ...(summary.videos ?? { added: 0, updated: 0, scanned: 0 }), pages: run.pages, stoppedReason: run.stoppedReason }
        library.state.lastVideoSyncAt = now
        library.state.lastVideoCursor = run.nextMaxTime
      }

      if (scope === 'favorites' || scope === 'all') {
        const run = await this.pageList({
          command: ['user', 'favorites'],
          normalize: normalizeFavoriteList,
          maxPages: Math.min(50, Math.max(1, Number(request.maxPages) || 20)),
          onPage: (items) => {
            const { added, updated } = upsert(library.favorites, items, now)
            summary.favorites = (summary.favorites ?? { added: 0, updated: 0, scanned: 0 })
            summary.favorites.added += added
            summary.favorites.updated += updated
            summary.favorites.scanned += items.length
          },
        })
        if (!run.ok) {
          await saveLibrary(library)
          return businessError(run.error?.code ?? 'LIBRARY_SYNC_FAILED', run.error?.message ?? '收藏同步失败')
        }
        summary.favorites = { ...(summary.favorites ?? { added: 0, updated: 0, scanned: 0 }), pages: run.pages, stoppedReason: run.stoppedReason }
        library.state.lastFavoriteSyncAt = now
        library.state.lastFavoriteCursor = run.nextMaxTime
      }

      if (request.withText) {
        summary.text = await fillMissingTexts((a, t) => this.cli(a, t), library, request.textLimit, now)
      }

      await saveLibrary(library)
      summary.counts = { videos: library.videos.size, favorites: library.favorites.size }
      this.notify('sync', summary.counts)
      return summary
    })
  }

  /** Panel "补文案" button: fill the next batch of missing texts. */
  async fillText(request = {}) {
    const c = this.controller
    if (!c.cliPath) return businessError('CLI_MISSING', 'douyin-open-cli 未安装或未找到')
    return withLibraryLock(c.libraryDir, async () => {
      const library = await loadLibrary(c.libraryDir)
      const result = await fillMissingTexts((a, t) => this.cli(a, t), library, request.limit ?? 10)
      await saveLibrary(library)
      const counts = { videos: library.videos.size, favorites: library.favorites.size }
      this.notify('text', { filled: result.filled })
      return { ...result, counts }
    })
  }

  async porterProbe() {
    const tools = await probeTools()
    return { ok: true, ...tools, dir: porterRoot(this.controller.libraryDir) }
  }

  async porterInspect(request = {}) {
    return inspectSource(request.url)
  }

  async porterDownload(request = {}) {
    const value = await startDownload(this.controller.libraryDir, request)
    this.notify('porter', { id: value?.id ?? null, status: value?.status ?? 'unknown' })
    return value
  }

  async porterRender(request = {}) {
    const value = await startRender(this.controller.libraryDir, request)
    this.notify('porter', { id: value?.id ?? null, status: value?.status ?? 'unknown' })
    return value
  }

  async porterJobs(request = {}) {
    return { jobs: await listJobs(this.controller.libraryDir, request.limit) }
  }

  async exportLibrary(request) {    const value = await exportLibraryFile(this.controller.libraryDir, request)
    if (value && !value.error) this.notify('export', { path: value.path })
    return value
  }

  async recentExports() {
    return recentExportFiles(this.controller.libraryDir)
  }

  /**
   * Phase one of the panel login: reuse an existing session or return a QR as
   * a data URL. The browser cannot read a local PNG path, so the host inlines
   * it — the QR is short-lived and only travels over the local connection.
   */
  async loginBegin(request = {}) {
    const c = this.controller
    if (!c.cliPath) return businessError('CLI_MISSING', 'douyin-open-cli 未安装或未找到')
    const args = ['auth', 'login', '--begin']
    if (request.force) args.push('--force')
    const r = await this.cli(args, 60_000)
    if (!r.ok) return { error: r.error ?? { code: 'AUTH_LOGIN_FAILED', message: '登录发起失败' }, data: r.data ?? null }
    const d = r.data ?? {}
    const status = d.status ?? 'unknown'
    return {
      ok: true,
      status,
      loggedIn: status === 'success',
      pending: status === 'pending',
      qrDataUrl: status === 'pending' ? await readQrDataUrl(d.qr_image_path) : null,
      qrImagePath: d.qr_image_path ?? null,
      expiresAt: d.expires_at ?? null,
      expiresAtText: d.expires_at_text ?? null,
      retryAfterSeconds: d.retry_after_seconds ?? null,
      verificationUrl: d.verification_url ?? null,
    }
  }

  /** Phase two: check the pending login once (never a polling loop). */
  async loginComplete() {
    const c = this.controller
    if (!c.cliPath) return businessError('CLI_MISSING', 'douyin-open-cli 未安装或未找到')
    const r = await this.cli(['auth', 'login', '--complete'], 60_000)
    if (!r.ok) return { error: r.error ?? { code: 'AUTH_LOGIN_FAILED', message: '登录确认失败' }, data: r.data ?? null }
    const status = r.data?.status ?? 'unknown'
    return { ok: status === 'success', status, pending: status === 'pending' }
  }

  /** Explicit user-requested logout. */
  async logout() {
    const c = this.controller
    if (!c.cliPath) return businessError('CLI_MISSING', 'douyin-open-cli 未安装或未找到')
    const r = await this.cli(['auth', 'logout'], 20_000)
    if (!r.ok) return businessError(r.error?.code ?? 'AUTH_LOGOUT_FAILED', r.error?.message ?? '退出失败')
    return { ok: true }
  }

  /** Transport-free page walk (shared with the tools layer semantics). */
  async pageList({ command, normalize, maxPages, onPage }) {
    return walkPages({
      fetchPage: async (q) => {
        const args = [...command, '--count', String(q.count), '--max-time', String(q.maxTime)]
        if (q.minTime) args.push('--min-time', String(q.minTime))
        return this.cli(args, 30_000)
      },
      normalize: (data) => {
        const { videos, favorites, cursor } = normalize(data)
        return { items: videos ?? favorites ?? [], cursor }
      },
      count: 30,
      maxPages,
      onPage,
    })
  }
}

for (const m of DOUYIN_REMOTE_METHODS) markRemoteMethod(DouyinRemote.prototype, m)

/**
 * The strict-registry contribution claiming the `douyin/*` endpoints —
 * identity-free, survives any typert-protocol module split (same rationale
 * as dsh-lingxi's lingxiTypertContribution).
 */
export function douyinTypertContribution() {
  return {
    package: 'dsh-douyin',
    face: 'host',
    schemas: [],
    invocations: DOUYIN_REMOTE_METHODS.map((method) => ({
      id: `dsh-douyin#douyin/${method}`,
      service: 'douyin',
      namespace: 'douyin',
      method,
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'request', wire: 'request', source: 'json', codec: { mode: 'src-json' } },
      ],
      result: { mode: 'src-json' },
    })),
  }
}

/**
 * @param {object} ctx - the Cordis context (or a test double).
 * @param {object} controller - live plugin state (cliPath/env/libraryDir/…).
 * @returns {DouyinRemote|null} the service, or null when ctx cannot host it.
 */
export function installDouyinRemote(ctx, controller) {
  if (ctx === undefined || ctx === null || ctx.reflect === undefined) return null
  const service = new DouyinRemote(ctx, controller)
  const typert = typeof ctx.get === 'function' ? ctx.get('typert') : undefined
  if (typert !== undefined && typeof typert.register === 'function') {
    const disposeClaim = typert.register(douyinTypertContribution())
    if (typeof disposeClaim === 'function') {
      ctx.effect(() => disposeClaim, 'dsh-douyin: typert strict claim')
    }
  }
  return service
}
