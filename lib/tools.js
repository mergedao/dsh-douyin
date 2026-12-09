/**
 * dsh-douyin — agent tools.
 *
 * Two layers:
 *   1. transport tools — 1:1 with douyin-open-cli commands (auth, video, user, self)
 *   2. workbench tools — local library: sync / query / stats / export
 *
 * Auth is the only interactive step: `douyin_auth_login` is a two-phase
 * begin/complete flow so the agent can embed the QR image in the same message
 * it sends to the user, per the official skill's rules.
 *
 * @module lib/tools.js
 */

import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { runCli } from './cli.js'
import { normalizeVideoList, normalizeFavoriteList } from './normalize.js'
import { defaultLibraryDir, libraryPaths, loadLibrary, saveLibrary, upsert, queryRecords, withLibraryLock } from './store.js'
import { walkPages } from './sync.js'
import { libraryStats } from './analyze.js'
import { renderExport } from './export.js'
import { probeTools, inspectSource, downloadSource, renderVertical, listJobs } from './porter.js'

/** DSH tool output must be lossless JSON (no undefined / NaN / Infinity). */
export function losslessJson(value) {
  return JSON.parse(JSON.stringify(value, (_key, item) => {
    if (typeof item === 'number' && !Number.isFinite(item)) return null
    return item
  }))
}

/** Normalize error into a compact { code, message } surface. */
function errorSurface(result, fallbackCode) {
  const e = result?.error ?? {}
  const code = e.code ?? fallbackCode
  let message = e.message ?? `命令失败（${code}）`
  if (e.logId) message += `（LogID: ${e.logId}）`
  return { code, message }
}

export function buildToolDefinitions(remote) {
  const withLibrary = { ...remote, libraryDir: remote.libraryDir || defaultLibraryDir() }
  return buildTools(withLibrary).map((tool) => ({
    ...tool,
    async execute(...args) {
      return losslessJson(await tool.execute(...args))
    },
  }))
}

/** Page a list command until the server cursor runs out. */
async function syncList(remote, { command, normalize, page }) {
  return walkPages({
    fetchPage: async (q) => {
      const args = [...command, '--count', String(q.count), '--max-time', String(q.maxTime)]
      if (q.minTime) args.push('--min-time', String(q.minTime))
      return runCli({ cliPath: remote.cliPath, args, env: remote.env, timeoutMs: remote.timeoutMs, execFileImpl: remote.execFileImpl })
    },
    // normalizeVideoList / normalizeFavoriteList return named arrays; the walk
    // only cares about a generic item list.
    normalize: (data) => {
      const { videos, favorites, cursor } = normalize(data)
      return { items: videos ?? favorites ?? [], cursor }
    },
    ...page,
  })
}

/**
 * Lightweight library refresh right after a successful login: syncs the latest
 * videos + favorites so the workbench is current the moment auth completes.
 * Never throws — the login result must survive even if sync fails.
 */
async function syncAfterLogin(remote, libraryDir) {
  try {
    return await withLibraryLock(libraryDir, async () => {
      const library = await loadLibrary(libraryDir)
      const now = Date.now()
      const summary = { videos: null, favorites: null }
      const kinds = [
        ['videos', ['video', 'list'], normalizeVideoList, 'Video'],
        ['favorites', ['user', 'favorites'], normalizeFavoriteList, 'Favorite'],
      ]
      for (const [key, command, normalize, cap] of kinds) {
        const run = await syncList(remote, {
          command,
          normalize,
          page: {
            maxPages: 5,
            minTime: 0,
            maxTime: now,
            onPage: (items) => {
              const { added, updated } = upsert(library[key], items, now)
              summary[key] = (summary[key] ?? { added: 0, updated: 0, scanned: 0 })
              summary[key].added += added
              summary[key].updated += updated
              summary[key].scanned += items.length
            },
          },
        })
        if (!run.ok) {
          summary[key] = { error: run.error?.code ?? 'SYNC_FAILED' }
          continue
        }
        summary[key] = { ...(summary[key] ?? { added: 0, updated: 0, scanned: 0 }), pages: run.pages, stoppedReason: run.stoppedReason }
        library.state[`last${cap}SyncAt`] = now
        library.state[`last${cap}Cursor`] = run.nextMaxTime
      }
      await saveLibrary(library)
      return { ...summary, counts: { videos: library.videos.size, favorites: library.favorites.size } }
    })
  } catch (err) {
    return { error: String(err?.message ?? err).slice(0, 120) }
  }
}

function buildTools(remote) {
  const libraryDir = remote.libraryDir
  const cli = (args, extra = {}) => runCli({
    cliPath: remote.cliPath,
    args,
    env: remote.env,
    timeoutMs: remote.timeoutMs,
    execFileImpl: remote.execFileImpl,
    ...extra,
  })
  return [
    {
      name: 'douyin_auth_status',
      description: '查看抖音开放 CLI 登录状态：是否登录、open_id、票据过期时间、还缺哪些授权 scope。日常查询前先调它；缺 scope 或票据过期时再引导扫码登录。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 20_000,
      async execute() {
        const result = await cli(['auth', 'status'])
        if (!result.ok) return { ok: false, ...errorSurface(result, 'AUTH_STATUS_FAILED'), data: result.data ?? null }
        const d = result.data ?? {}
        return {
          ok: true,
          loggedIn: Boolean(d.logged_in),
          openId: d.open_id ?? null,
          expiresAt: d.expires_at ?? null,
          tokenExpired: Boolean(d.token_expired),
          credentialStatus: d.credential_status ?? null,
          scopeInsufficient: Boolean(d.scope_insufficient ?? d.missing_scopes?.length),
          missingScopes: d.missing_scopes ?? [],
          requiredScopes: d.required_scopes ?? null,
          reauthorizationRequired: Boolean(d.reauthorization_required),
          data: d,
        }
      },
    },
    {
      name: 'douyin_auth_login',
      description: '抖音扫码登录（两段式）。step=begin 发起或复用待确认流程：status=success 表示已有有效登录态不用扫码；status=pending 返回 qr_image_path（必须把该 PNG 原图嵌入发给用户的同一条消息）和 expires_at。用户确认扫码后，step=complete 检查一次授权结果（按 retry_after_seconds 串行，不要并发轮询）。pending 不算登录成功。',
      parameters: {
        type: 'object',
        properties: {
          step: { type: 'string', enum: ['begin', 'complete'], description: 'begin=发起/复用待确认流程；complete=检查一次授权结果' },
          force: { type: 'boolean', description: '仅 begin 时可用：强制重新授权（默认 false，复用有效登录态）' },
        },
        required: ['step'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 90_000,
      async execute(args) {
        const step = args?.step ?? 'begin'
        const cliArgs = ['auth', 'login']
        if (step === 'complete') cliArgs.push('--complete')
        else if (args?.force) cliArgs.push('--begin', '--force')
        else cliArgs.push('--begin')
        const result = await cli(cliArgs)
        if (!result.ok) return { ok: false, ...errorSurface(result, 'AUTH_LOGIN_FAILED'), data: result.data ?? null }
        const d = result.data ?? {}
        const status = d.status ?? 'unknown'
        const out = {
          ok: true,
          status,
          // success: 复用已有登录态；pending: 需扫码
          loggedIn: status === 'success',
          pending: status === 'pending',
          qrImagePath: d.qr_image_path ?? null,
          expiresAt: d.expires_at ?? null,
          expiresAtText: d.expires_at_text ?? null,
          retryAfterSeconds: d.retry_after_seconds ?? null,
          verificationUrl: d.verification_url ?? null,
          data: d,
        }
        // 登录确认成功后自动刷新本地内容库（作品+收藏），让工作台立刻是最新的。
        if (step === 'complete' && status === 'success') {
          out.sync = await syncAfterLogin(remote, libraryDir)
        }
        if (status === 'pending' && out.qrImagePath) {
          out.text = `请用抖音「扫一扫」扫描下方二维码完成登录，完成后回复「已确认」。二维码有效期至 ${out.expiresAtText ?? out.expiresAt ?? '未知'}。\n![抖音登录二维码](${out.qrImagePath})`
        } else if (status === 'success') {
          out.text = '已有有效的抖音登录态，直接复用，无需扫码。'
        }
        return out
      },
    },
    {
      name: 'douyin_auth_logout',
      description: '退出抖音登录并删除本地登录态（副作用操作，仅当用户明确要求退出时调用）。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 20_000,
      async execute() {
        const result = await cli(['auth', 'logout'])
        if (!result.ok) return { ok: false, ...errorSurface(result, 'AUTH_LOGOUT_FAILED'), data: result.data ?? null }
        return { ok: true, loggedOut: true, text: '已退出抖音登录。', data: result.data ?? null }
      },
    },
    {
      name: 'douyin_video_list',
      description: '查询自己发布的抖音作品列表（单页，最多 30 条）。日常盘库优先用 douyin_library_sync 建库；这里用于临时精确查询。时间范围 [minTime, maxTime) 左闭右开、Unix 毫秒；返回的 cursor 可作为下一次 maxTime 续页（保持同一 minTime）。',
      parameters: {
        type: 'object',
        properties: {
          count: { type: 'integer', minimum: 1, maximum: 30, description: '最大条数，默认 20；过滤后可能少于该值' },
          minTime: { type: 'integer', description: '投稿时间下界（Unix 毫秒，包含）；不传不限制' },
          maxTime: { type: 'integer', description: '投稿时间上界（Unix 毫秒，不包含）；默认当前时间' },
          type: { type: 'string', description: '媒体类型过滤（video 等；image 是否支持未确认）' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 30_000,
      async execute(args) {
        const cliArgs = ['video', 'list', '--output', 'json']
        if (args?.count != null) cliArgs.push('--count', String(args.count))
        if (args?.minTime != null) cliArgs.push('--min-time', String(args.minTime))
        if (args?.maxTime != null) cliArgs.push('--max-time', String(args.maxTime))
        if (args?.type) cliArgs.push('--type', String(args.type))
        const result = await cli(cliArgs)
        if (!result.ok) return { ok: false, ...errorSurface(result, 'VIDEO_LIST_FAILED'), data: result.data ?? null }
        const { videos, cursor } = normalizeVideoList(result.data)
        return { ok: true, count: videos.length, cursor, videos, data: result.data }
      },
    },
    {
      name: 'douyin_video_text',
      description: '获取单个抖音作品的高质文本（high_quality_text，搜索侧文案，不是视频文件）。videoId 必须是用户提供或真实查询结果里的作品 ID。若库里或列表里已有文本，直接用，不要重复请求。',
      parameters: {
        type: 'object',
        properties: {
          videoId: { type: 'string', description: '作品 ID（数字字符串，来自用户或查询结果）' },
        },
        required: ['videoId'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 30_000,
      async execute(args) {
        const result = await cli(['video', 'text', '--video-id', String(args.videoId)])
        if (!result.ok) return { ok: false, ...errorSurface(result, 'VIDEO_TEXT_FAILED'), data: result.data ?? null }
        const d = result.data ?? {}
        const text = d.high_quality_text ?? d.highQualityText ?? d.text ?? null
        return { ok: true, videoId: String(args.videoId), highQualityText: text, data: d }
      },
    },
    {
      name: 'douyin_user_favorites',
      description: '查询当前账号收藏的作品（单页，最多 30 条）。盘库优先用 douyin_library_sync；注意时间单位为 Unix 微秒（µs），范围 [minTime, maxTime) 左闭右开。展示实际收藏，不要误称点赞。',
      parameters: {
        type: 'object',
        properties: {
          count: { type: 'integer', minimum: 1, maximum: 30, description: '最大条数，默认 20' },
          minTime: { type: 'integer', description: '收藏行为时间下界（Unix 微秒）；不传不限制' },
          maxTime: { type: 'integer', description: '收藏行为时间上界（Unix 微秒）；默认当前时间' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 30_000,
      async execute(args) {
        const cliArgs = ['user', 'favorites', '--output', 'json']
        if (args?.count != null) cliArgs.push('--count', String(args.count))
        if (args?.minTime != null) cliArgs.push('--min-time', String(args.minTime))
        if (args?.maxTime != null) cliArgs.push('--max-time', String(args.maxTime))
        const result = await cli(cliArgs)
        if (!result.ok) return { ok: false, ...errorSurface(result, 'USER_FAVORITES_FAILED'), data: result.data ?? null }
        const { favorites, cursor } = normalizeFavoriteList(result.data)
        return { ok: true, count: favorites.length, cursor, favorites, data: result.data }
      },
    },
    {
      name: 'douyin_library_sync',
      description: '把作品/收藏增量同步进本地内容库（默认 ~/.dsh-douyin，可配置），自动翻页、按 item_id 去重、保留首次入库时间。建库、复盘、导出前先跑它。可选 withText 批量补齐缺失的文案（限量，逐条串行）。',
      parameters: {
        type: 'object',
        properties: {
          scope: { type: 'string', enum: ['videos', 'favorites', 'all'], description: '同步范围，默认 all' },
          minTime: { type: 'integer', description: '只同步该时间之后的内容（作品毫秒；收藏微秒，由 CLI 决定口径）' },
          maxTime: { type: 'integer', description: '同步上界；默认当前时间' },
          maxPages: { type: 'integer', minimum: 1, maximum: 50, description: '最多翻页数，默认 20' },
          withText: { type: 'boolean', description: '是否为库中缺文案的作品补拉 high_quality_text（默认 false）' },
          textLimit: { type: 'integer', minimum: 1, maximum: 50, description: '本次最多补几条文案，默认 10' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 180_000,
      async execute(args) {
        const scope = args?.scope ?? 'all'
        return withLibraryLock(libraryDir, async () => {
          const library = await loadLibrary(libraryDir)
          const now = Date.now()
          const summary = { ok: true, libraryDir, scope, videos: null, favorites: null, text: null }

          if (scope === 'videos' || scope === 'all') {
            const run = await syncList(remote, {
              command: ['video', 'list'],
              normalize: normalizeVideoList,
              page: {
                maxPages: args?.maxPages ?? 20,
                minTime: args?.minTime ?? 0,
                maxTime: args?.maxTime ?? now,
                onPage: (items) => {
                  const { added, updated } = upsert(library.videos, items, now)
                  summary.videos = (summary.videos ?? { added: 0, updated: 0, scanned: 0 })
                  summary.videos.added += added
                  summary.videos.updated += updated
                  summary.videos.scanned += items.length
                },
              },
            })
            if (!run.ok) {
              await saveLibrary(library)
              return { ok: false, ...errorSurface(run, 'LIBRARY_SYNC_FAILED'), libraryDir, videos: summary.videos }
            }
            summary.videos = { ...(summary.videos ?? { added: 0, updated: 0, scanned: 0 }), pages: run.pages, stoppedReason: run.stoppedReason }
            library.state.lastVideoSyncAt = now
            library.state.lastVideoCursor = run.nextMaxTime
          }

          if (scope === 'favorites' || scope === 'all') {
            const run = await syncList(remote, {
              command: ['user', 'favorites'],
              normalize: normalizeFavoriteList,
              page: {
                maxPages: args?.maxPages ?? 20,
                minTime: args?.minTime ?? 0,
                maxTime: args?.maxTime ?? now,
                onPage: (items) => {
                  const { added, updated } = upsert(library.favorites, items, now)
                  summary.favorites = (summary.favorites ?? { added: 0, updated: 0, scanned: 0 })
                  summary.favorites.added += added
                  summary.favorites.updated += updated
                  summary.favorites.scanned += items.length
                },
              },
            })
            if (!run.ok) {
              await saveLibrary(library)
              return { ok: false, ...errorSurface(run, 'LIBRARY_SYNC_FAILED'), libraryDir, videos: summary.videos, favorites: summary.favorites }
            }
            summary.favorites = { ...(summary.favorites ?? { added: 0, updated: 0, scanned: 0 }), pages: run.pages, stoppedReason: run.stoppedReason }
            library.state.lastFavoriteSyncAt = now
            library.state.lastFavoriteCursor = run.nextMaxTime
          }

          if (args?.withText) {
            const limit = Math.min(50, Math.max(1, Number(args.textLimit) || 10))
            const missing = [...library.videos.values()]
              .filter((row) => !row.highQualityText && row.id)
              .sort((a, b) => (b.createTime ?? 0) - (a.createTime ?? 0))
              .slice(0, limit)
            const filled = []
            const failed = []
            for (const video of missing) {
              const reply = await cli(['video', 'text', '--video-id', video.id])
              const text = reply.ok ? (reply.data?.high_quality_text ?? reply.data?.text ?? null) : null
              if (text) {
                upsert(library.videos, [{ id: video.id, highQualityText: String(text) }], now)
                filled.push(video.id)
              } else {
                failed.push({ id: video.id, code: reply.error?.code ?? 'NO_TEXT' })
              }
            }
            summary.text = { requested: missing.length, filled: filled.length, failed }
          }

          await saveLibrary(library)
          summary.counts = { videos: library.videos.size, favorites: library.favorites.size }
          return summary
        })
      },
    },
    {
      name: 'douyin_library_query',
      description: '查询本地内容库（作品/收藏），支持关键词（标题+文案+作者）、时间范围、时间排序、只看有文案的。先 douyin_library_sync 建库，再查。',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['videos', 'favorites'], description: '查哪一侧，默认 videos' },
          keyword: { type: 'string', description: '关键词，匹配标题、文案、作者（不区分大小写）' },
          from: { type: 'integer', description: '起始时间（Unix 毫秒，包含）' },
          to: { type: 'integer', description: '结束时间（Unix 毫秒，不包含）' },
          limit: { type: 'integer', minimum: 1, maximum: 100, description: '返回条数，默认 20' },
          order: { type: 'string', enum: ['desc', 'asc'], description: '按时间排序，默认 desc' },
          onlyWithText: { type: 'boolean', description: '只看已有文案的记录' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 30_000,
      async execute(args) {
        const library = await loadLibrary(libraryDir)
        const kind = args?.kind ?? 'videos'
        const rows = kind === 'favorites' ? [...library.favorites.values()] : [...library.videos.values()]
        const result = queryRecords(rows, args ?? {})
        return {
          ok: true,
          kind,
          total: result.total,
          matched: result.rows.length,
          libraryCount: rows.length,
          rows: result.rows,
        }
      },
    },
    {
      name: 'douyin_library_stats',
      description: '本地内容库体检：总量、文案覆盖率、发布节奏（按月、最长空档）、标题长度、类型分布、高频词、话题标签。只能做内容面分析——CLI 不提供播放/点赞/完播数据。',
      parameters: {
        type: 'object',
        properties: {
          keywordLimit: { type: 'integer', minimum: 0, maximum: 100, description: '高频词条数，默认 20' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 30_000,
      async execute(args) {
        const library = await loadLibrary(libraryDir)
        const stats = libraryStats(library, { keywordLimit: args?.keywordLimit ?? 20 })
        return {
          ok: true,
          libraryDir,
          ...stats,
          synced: {
            lastVideoSyncAt: library.state.lastVideoSyncAt ?? null,
            lastFavoriteSyncAt: library.state.lastFavoriteSyncAt ?? null,
          },
        }
      },
    },
    {
      name: 'douyin_library_export',
      description: '把本地库导出成 Markdown 选题库 / CSV（给表格）/ JSON，写到库目录 exports/，返回绝对路径。导出前置：先 sync；包含文案默认 true。',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['videos', 'favorites'], description: '导出哪一侧，默认 videos' },
          format: { type: 'string', enum: ['markdown', 'csv', 'json'], description: '格式，默认 markdown' },
          includeText: { type: 'boolean', description: '是否包含文案，默认 true' },
          from: { type: 'integer', description: '起始时间（Unix 毫秒，包含）' },
          to: { type: 'integer', description: '结束时间（Unix 毫秒，不包含）' },
          title: { type: 'string', description: 'Markdown 标题，可选' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 30_000,
      async execute(args) {
        const kind = args?.kind ?? 'videos'
        const format = args?.format ?? 'markdown'
        const includeText = args?.includeText !== false
        return withLibraryLock(libraryDir, async () => {
          const library = await loadLibrary(libraryDir)
          const rows = [...(kind === 'favorites' ? library.favorites.values() : library.videos.values())]
          const { rows: selected } = queryRecords(rows, { from: args?.from, to: args?.to, limit: Number.MAX_SAFE_INTEGER })
          const rendered = renderExport(selected, { format, kind, includeText, title: args?.title })
          const paths = libraryPaths(libraryDir)
          await fs.mkdir(paths.exports, { recursive: true })
          const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
          const path = join(paths.exports, `douyin-${kind}-${stamp}.${rendered.extension}`)
          await fs.writeFile(path, rendered.text, 'utf8')
          return {
            ok: true,
            path,
            kind,
            format,
            count: selected.length,
            bytes: Buffer.byteLength(rendered.text, 'utf8'),
            preview: rendered.text.slice(0, 600),
          }
        })
      },
    },
    {
      name: 'douyin_library_fill_text',
      description: '给本地库里缺文案的作品补 high_quality_text：最新优先、逐条串行、每次最多 50 条。等价于工作台「文案」页的「补一批」，用于在对话里批量补齐后再改写/做选题。',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 50, description: '本次最多补多少条，默认 10' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 120_000,
      async execute(args) {
        const limit = Math.min(50, Math.max(1, Number(args?.limit) || 10))
        return withLibraryLock(libraryDir, async () => {
          const library = await loadLibrary(libraryDir)
          const missing = [...library.videos.values()]
            .filter((row) => !row.highQualityText && row.id)
            .sort((a, b) => (b.createTime ?? 0) - (a.createTime ?? 0))
            .slice(0, limit)
          const filled = []
          const failed = []
          for (const video of missing) {
            const result = await cli(['video', 'text', '--video-id', String(video.id)], { timeoutMs: 30_000 })
            const body = result.ok ? (result.data?.data ?? result.data ?? null) : null
            const raw = body ? (body.high_quality_text ?? body.text ?? null) : null
            const text = typeof raw === 'string' ? raw.trim() : null
            if (text) {
              upsert(library.videos, [{ id: video.id, highQualityText: String(text) }], Date.now())
              filled.push(video.id)
            } else {
              failed.push({ id: video.id, code: result.error?.code ?? 'NO_TEXT' })
            }
          }
          await saveLibrary(library)
          return {
            ok: true,
            requested: missing.length,
            filled: filled.length,
            failed,
            counts: { videos: library.videos.size, favorites: library.favorites.size },
          }
        })
      },
    },
    {
      name: 'douyin_self_update',
      description: '检查 douyin-open-cli 是否有新版本；install=true 时执行升级（macOS/Linux 自动升级二进制和 Skill，Windows 需手动）。',
      parameters: {
        type: 'object',
        properties: {
          install: { type: 'boolean', description: 'true=执行升级；默认 false 只检查' },
        },
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.text ?? JSON.stringify(v.data ?? v) }] },
      timeoutMs: 60_000,
      async execute(args) {
        const cliArgs = ['self', 'update']
        if (!args?.install) cliArgs.push('--check')
        const result = await cli(cliArgs)
        if (!result.ok) return { ok: false, ...errorSurface(result, 'SELF_UPDATE_FAILED'), data: result.data ?? null }
        return { ok: true, data: result.data ?? null }
      },
    },

    {
      name: 'douyin_porter_probe',
      description: '搬运链路依赖体检：yt-dlp / ffmpeg 是否安装、版本、job 目录。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
      timeoutMs: 30_000,
      async execute() {
        return losslessJson(await probeTools())
      },
    },
    {
      name: 'douyin_porter_inspect',
      description: '解析 YouTube / TikTok / X 视频链接的元数据（标题、作者、时长、封面），不下载。',
      parameters: {
        type: 'object',
        properties: { url: { type: 'string', description: '视频页链接' } },
        required: ['url'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.error ? `解析失败：${v.error.message}` : `${v.title} · ${v.uploader} · ${v.duration}s` }] },
      timeoutMs: 90_000,
      async execute(args) {
        return losslessJson(await inspectSource(args?.url))
      },
    },
    {
      name: 'douyin_porter_download',
      description: '把源视频下载到本地 job 目录（~/.dsh-douyin/porter/<id>/source.mp4）。仅下载你拥有授权或可二创的素材。',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: '视频页链接' },
          title: { type: 'string', description: '标题（可选，来自 inspect）' },
          uploader: { type: 'string', description: '作者（可选）' },
          duration: { type: 'number', description: '时长秒（可选）' },
        },
        required: ['url'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.error ? `下载失败：${v.error.message}` : `已下载 → ${v.sourcePath}（${Math.round((v.bytes ?? 0) / 1e6)}MB）` }] },
      timeoutMs: 900_000,
      async execute(args) {
        return losslessJson(await downloadSource(defaultLibraryDir(), args ?? {}))
      },
    },
    {
      name: 'douyin_porter_render',
      description: '把已下载的 job 转成 1080×1920 竖屏成片（原比例居中 + 模糊背景补边）。',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string', description: 'job id' } },
        required: ['id'],
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: v.error ? `转码失败：${v.error.message}` : `成片 → ${v.outputPath}` }] },
      timeoutMs: 1_200_000,
      async execute(args) {
        return losslessJson(await renderVertical(defaultLibraryDir(), args ?? {}))
      },
    },
    {
      name: 'douyin_porter_jobs',
      description: '列出最近的搬运任务（解析/下载/成片状态、路径）。',
      parameters: {
        type: 'object',
        properties: { limit: { type: 'number', description: '返回条数，默认 20' } },
        additionalProperties: false,
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => [{ type: 'text', text: (v.jobs ?? []).map((j) => `${j.id} [${j.status}] ${j.title ?? j.url}`).join('\n') || '暂无搬运任务' }] },
      timeoutMs: 15_000,
      async execute(args) {
        return losslessJson({ jobs: await listJobs(defaultLibraryDir(), args?.limit) })
      },
    },
  ]
}
