/**
 * dsh-douyin — porting / re-creation pipeline.
 *
 * The official CLI can only read (auth / my videos / favorites), and Douyin's
 * publish OpenAPI needs the `video.create.bind` ability plus an approved app.
 * This module therefore prepares a publish-ready package locally:
 *
 *   inspect  → read a source URL's metadata (yt-dlp)
 *   download → pull the source video into the job folder
 *   render   → 1080×1920 vertical cut with a blurred background pad (ffmpeg)
 *   jobs     → list prepared packages
 *
 * Publishing itself stays a deliberate manual step in 抖音创作服务平台, so the
 * user reviews rights + content before it goes out.
 *
 * @module lib/porter.js
 */

import { execFile, execFileSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { defaultLibraryDir } from './store.js'

const execFileAsync = promisify(execFile)

/** macOS GUI apps often have no *_proxy env; read the system proxy as a fallback. */
function systemProxy() {
  if (process.platform !== 'darwin') return null
  try {
    const text = execFileSync('scutil', ['--proxy'], { timeout: 2000, encoding: 'utf8' })
    const enabled = /HTTPSEnable\s*:\s*1/.test(text) || /HTTPEnable\s*:\s*1/.test(text)
    if (!enabled) return null
    const host = (text.match(/(?:HTTPS|HTTP)Proxy\s*:\s*(\S+)/) || [])[1]
    const port = (text.match(/(?:HTTPS|HTTP)Port\s*:\s*(\d+)/) || [])[1]
    if (!host || !port) return null
    return `http://${host}:${port}`
  } catch {
    return null
  }
}

/**
 * Proxy resolution, most specific first:
 *   1. DOUYIN_PORTER_PROXY (explicit override for this pipeline)
 *   2. HTTPS_PROXY / https_proxy
 *   3. HTTP_PROXY / http_proxy
 *   4. ALL_PROXY / all_proxy
 *   5. macOS system proxy (scutil --proxy)
 */
let proxyCache
export function resolveProxy() {
  if (proxyCache !== undefined) return proxyCache
  const env = process.env
  proxyCache = env.DOUYIN_PORTER_PROXY || env.HTTPS_PROXY || env.https_proxy
    || env.HTTP_PROXY || env.http_proxy || env.ALL_PROXY || env.all_proxy
    || systemProxy() || null
  return proxyCache
}

/** `--proxy` args when a proxy can be resolved; empty otherwise. */
function proxyArgs() {
  const proxy = resolveProxy()
  return proxy ? ['--proxy', proxy] : []
}

export const PORTER_MAX_JOBS = 30

export function porterRoot(libraryDir) {
  return join(libraryDir || defaultLibraryDir(), 'porter')
}

function jobsFile(libraryDir) {
  return join(porterRoot(libraryDir), 'jobs.jsonl')
}

function safeId() {
  return new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14) + '-' + Math.random().toString(36).slice(2, 6)
}

async function binaryVersion(bin, args = ['--version']) {
  try {
    const { stdout } = await execFileAsync(bin, args, { timeout: 15_000, maxBuffer: 1024 * 1024 })
    return { available: true, path: bin, version: String(stdout).trim().split('\n')[0].slice(0, 80) }
  } catch (err) {
    return { available: false, path: null, version: null, error: err?.code === 'ENOENT' ? 'not-installed' : String(err?.message ?? err).slice(0, 120) }
  }
}

let probeCache = null

/** Cached probe (60s) so the panel can read it from `status` without an extra RPC. */
export async function probeToolsCached(ttlMs = 60_000) {
  if (probeCache && Date.now() - probeCache.at < ttlMs) return probeCache.value
  const value = await probeTools()
  probeCache = { at: Date.now(), value }
  return value
}

/** Which external tools are on this machine. */
export async function probeTools() {
  const [ytdlp, ffmpeg] = await Promise.all([
    binaryVersion('yt-dlp'),
    binaryVersion('ffmpeg', ['-version']),
  ])
  return { ytdlp, ffmpeg }
}

export function assertHttpUrl(value) {
  let parsed
  try {
    parsed = new URL(String(value ?? '').trim())
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  return parsed.toString()
}

/** yt-dlp metadata without downloading anything. */
export async function inspectSource(url, { timeoutMs = 60_000 } = {}) {
  const target = assertHttpUrl(url)
  if (!target) return { ok: false, error: { code: 'INVALID_URL', message: '需要一个 http(s) 链接' } }
  try {
    const { stdout } = await execFileAsync('yt-dlp', ['-J', '--no-playlist', '--no-warnings', '--socket-timeout', '8', '--retries', '1', ...proxyArgs(), target], {
      timeout: timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
    })
    const info = JSON.parse(stdout)
    return {
      ok: true,
      url: target,
      title: info.title ?? null,
      uploader: info.uploader ?? info.channel ?? null,
      duration: typeof info.duration === 'number' ? info.duration : null,
      thumbnail: info.thumbnail ?? null,
      extractor: info.extractor_key ?? info.extractor ?? null,
      webpageUrl: info.webpage_url ?? target,
      viewCount: info.view_count ?? null,
      likeCount: info.like_count ?? null,
    }
  } catch (err) {
    const timedOut = Boolean(err?.killed) || err?.signal === 'SIGTERM' || /ETIMEDOUT|timed out/i.test(String(err?.message ?? ''))
    const raw = String(err?.stderr || err?.message || err).trim().split('\n').slice(-2).join(' ').slice(0, 240)
    return {
      ok: false,
      error: {
        code: timedOut ? 'SOURCE_UNREACHABLE' : 'INSPECT_FAILED',
        message: timedOut ? '连不上源站（14 秒超时）。这台机器直连 YouTube/TikTok/X 不通，请设 DOUYIN_PORTER_PROXY 代理。' : (raw || '解析失败'),
      },
    }
  }
}

async function readJobs(libraryDir) {
  try {
    const text = await fs.readFile(jobsFile(libraryDir), 'utf8')
    const rows = []
    for (const line of text.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        rows.push(JSON.parse(trimmed))
      } catch {
        /* skip broken line */
      }
    }
    return rows
  } catch {
    return []
  }
}

async function writeJobs(libraryDir, rows) {
  await fs.mkdir(porterRoot(libraryDir), { recursive: true })
  const text = rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '')
  await fs.writeFile(jobsFile(libraryDir), text, 'utf8')
}

export async function listJobs(libraryDir, limit = PORTER_MAX_JOBS) {
  const rows = await readJobs(libraryDir)
  return rows
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .slice(0, Math.min(PORTER_MAX_JOBS, Math.max(1, Number(limit) || PORTER_MAX_JOBS)))
}

async function upsertJob(libraryDir, patch) {
  const rows = await readJobs(libraryDir)
  const index = rows.findIndex((row) => row.id === patch.id)
  if (index >= 0) rows[index] = { ...rows[index], ...patch, updatedAt: Date.now() }
  else rows.push({ ...patch, createdAt: patch.createdAt ?? Date.now(), updatedAt: Date.now() })
  await writeJobs(libraryDir, rows)
  return index >= 0 ? rows[index] : rows[rows.length - 1]
}

/** yt-dlp into `porter/<id>/source.mp4`; resolves when the file is on disk. */
async function executeDownload(libraryDir, id, dir, target) {
  try {
    await upsertJob(libraryDir, { id, status: 'downloading' })
    await execFileAsync('yt-dlp', [
      '-f', 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b',
      '--merge-output-format', 'mp4',
      '--no-playlist', '--no-warnings', '--newline', '--socket-timeout', '15', '--retries', '2',
      ...proxyArgs(),
      '-o', join(dir, 'source.%(ext)s'),
      target,
    ], { timeout: 30 * 60_000, maxBuffer: 64 * 1024 * 1024 })
    const source = join(dir, 'source.mp4')
    const stat = await fs.stat(source)
    return upsertJob(libraryDir, { id, status: 'downloaded', sourcePath: source, bytes: stat.size })
  } catch (err) {
    const message = String(err?.stderr || err?.message || err).trim().split('\n').slice(-2).join(' ').slice(0, 300)
    return upsertJob(libraryDir, { id, status: 'failed', note: message || '下载失败' })
  }
}

/** Download one source (blocking — used by agent tools). */
export async function downloadSource(libraryDir, request = {}) {
  const target = assertHttpUrl(request.url)
  if (!target) return { ok: false, error: { code: 'INVALID_URL', message: '需要一个 http(s) 链接' } }
  const id = safeId()
  const dir = join(porterRoot(libraryDir), id)
  await fs.mkdir(dir, { recursive: true })
  await upsertJob(libraryDir, {
    id,
    url: target,
    title: typeof request.title === 'string' ? request.title.slice(0, 200) : null,
    uploader: typeof request.uploader === 'string' ? request.uploader.slice(0, 120) : null,
    duration: Number.isFinite(Number(request.duration)) ? Number(request.duration) : null,
    status: 'queued',
    dir,
  })
  return executeDownload(libraryDir, id, dir, target)
}

/**
 * Fire-and-forget variant for the panel: returns the job at once, yt-dlp keeps
 * running in the host so a slow CDN never blocks the RPC.
 */
export async function startDownload(libraryDir, request = {}) {
  const target = assertHttpUrl(request.url)
  if (!target) return { ok: false, error: { code: 'INVALID_URL', message: '需要一个 http(s) 链接' } }
  const id = safeId()
  const dir = join(porterRoot(libraryDir), id)
  await fs.mkdir(dir, { recursive: true })
  const job = await upsertJob(libraryDir, {
    id,
    url: target,
    title: typeof request.title === 'string' ? request.title.slice(0, 200) : null,
    uploader: typeof request.uploader === 'string' ? request.uploader.slice(0, 120) : null,
    duration: Number.isFinite(Number(request.duration)) ? Number(request.duration) : null,
    status: 'queued',
    dir,
  })
  executeDownload(libraryDir, id, dir, target).catch(() => {})
  return { ok: true, ...job }
}

/** ffmpeg 1080×1920 cut for one job dir. */
async function executeRender(libraryDir, job) {
  const output = join(job.dir, 'final.mp4')
  const filter = [
    '[0:v]split=2[bg][fg]',
    '[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=24[bgz]',
    '[fg]scale=1080:-2[fgz]',
    '[bgz][fgz]overlay=(W-w)/2:(H-h)/2',
  ].join(';')
  try {
    await upsertJob(libraryDir, { id: job.id, status: 'rendering' })
    await execFileAsync('ffmpeg', [
      '-y', '-i', job.sourcePath,
      '-filter_complex', filter,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart',
      output,
    ], { timeout: 30 * 60_000, maxBuffer: 64 * 1024 * 1024 })
    const stat = await fs.stat(output)
    return upsertJob(libraryDir, { id: job.id, status: 'ready', outputPath: output, outputBytes: stat.size })
  } catch (err) {
    const message = String(err?.stderr || err?.message || err).trim().split('\n').slice(-2).join(' ').slice(0, 300)
    return upsertJob(libraryDir, { id: job.id, status: 'failed', note: message || '转码失败' })
  }
}

/** Blocking render (agent tools). */
export async function renderVertical(libraryDir, request = {}) {
  const rows = await readJobs(libraryDir)
  const job = rows.find((row) => row.id === request.id)
  if (!job) return { ok: false, error: { code: 'JOB_NOT_FOUND', message: '没有这个任务' } }
  if (!job.sourcePath) return { ok: false, error: { code: 'NO_SOURCE', message: '先下载源视频' } }
  return executeRender(libraryDir, job)
}

/** Fire-and-forget render for the panel. */
export async function startRender(libraryDir, request = {}) {
  const rows = await readJobs(libraryDir)
  const job = rows.find((row) => row.id === request.id)
  if (!job) return { ok: false, error: { code: 'JOB_NOT_FOUND', message: '没有这个任务' } }
  if (!job.sourcePath) return { ok: false, error: { code: 'NO_SOURCE', message: '先下载源视频' } }
  executeRender(libraryDir, job).catch(() => {})
  return { ok: true, ...job, status: 'queued' }
}
