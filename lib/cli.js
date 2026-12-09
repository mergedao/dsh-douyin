/**
 * dsh-douyin — douyin-open-cli runner.
 *
 * The official `douyin-open-cli` binary is the ONLY data channel: auth,
 * token refresh, device signature, channel headers are all managed by the
 * CLI itself. This module just spawns it, parses its JSON stdout and
 * normalizes errors, so an official CLI upgrade extends the plugin's
 * capabilities with zero plugin changes.
 *
 * @module lib/cli.js
 */

import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

/**
 * Extra directories probed even when they are missing from `PATH` — GUI-launched
 * hosts (iTerm, launchd, Electron) often inherit a trimmed PATH that still has
 * the user's shell installs under ~/.local/bin or Homebrew.
 */
function fallbackDirs() {
  const dirs = []
  const home = homedir()
  if (home) dirs.push(join(home, '.local', 'bin'))
  dirs.push('/opt/homebrew/bin', '/usr/local/bin')
  return dirs
}

/**
 * Resolve the CLI binary path: config override first, then PATH lookup, then
 * common install directories. Never returns null — the bare command name is
 * returned as a last resort so `execFile` can still spawn via PATH and the
 * caller gets a real CLI error instead of `ERR_INVALID_ARG_TYPE`.
 */
export async function resolveCliPath(configured = '') {
  if (configured) return configured
  const candidates = ['douyin-open-cli']
  const seen = new Set(['douyin-open-cli'])
  const push = (path) => {
    if (path && !seen.has(path)) {
      seen.add(path)
      candidates.push(path)
    }
  }
  if (process.env.PATH) {
    for (const dir of process.env.PATH.split(':')) {
      if (dir) push(`${dir}/douyin-open-cli`)
    }
  }
  for (const dir of fallbackDirs()) push(`${dir}/douyin-open-cli`)
  for (const candidate of candidates) {
    try {
      await fs.access(candidate)
      return candidate
    } catch {
      /* keep looking */
    }
  }
  return 'douyin-open-cli'
}

/**
 * Run one CLI command and normalize its output.
 *
 * @param {object} opts
 * @param {string} opts.cliPath - resolved binary path (from resolveCliPath)
 * @param {string[]} opts.args - command tokens, e.g. ['video','list','--count','10']
 * @param {number} [opts.timeoutMs] - kill the child after this many ms
 * @param {object} [opts.env] - extra env (e.g. DOUYIN_OPEN_CLI_AUTH_DIR)
 * @param {Function} [opts.execFileImpl] - injectable execFile for tests
 * @returns {Promise<{ok: boolean, data: any, error: object|null, stderr: string}>}
 */
export async function runCli({ cliPath, args, timeoutMs = 30_000, env = {}, execFileImpl }) {
  const exec = execFileImpl ?? execFile
  // Bare-name fallback keeps spawn working even when resolution failed, so a
  // missing binary surfaces as a real CLI error rather than a null-arg crash.
  const bin = typeof cliPath === 'string' && cliPath ? cliPath : 'douyin-open-cli'
  let stdout = ''
  let stderr = ''
  try {
    const result = await new Promise((resolve, reject) => {
      const child = exec(bin, args, {
        timeout: timeoutMs,
        env: { ...process.env, ...env },
        maxBuffer: 16 * 1024 * 1024,
      }, (err, out, errOut) => {
        if (err) {
          err.stdout = out
          err.stderr = errOut
          reject(err)
          return
        }
        resolve({ stdout: out, stderr: errOut })
      })
      if (typeof child?.on === 'function') {
        child.on('error', reject)
      }
    })
    stdout = result.stdout ?? ''
    stderr = result.stderr ?? ''
  } catch (err) {
    // Spawn failure (binary missing / not executable) vs CLI error output.
    const code = err?.code
    const parsed = parseJson(err?.stdout)
    const data = parsed ?? null
    const fallback = { code: code ?? 'CLI_ERROR', message: String(err?.message ?? err) }
    return {
      ok: false,
      data,
      error: data && isCliErrorShape(data) ? errorOf(data, fallback) : fallback,
      stderr: String(err?.stderr ?? stderr),
    }
  }

  const parsed = parseJson(stdout)
  if (!parsed) {
    return {
      ok: false,
      data: null,
      error: { code: 'CLI_NON_JSON', message: `CLI 输出不是 JSON：${stdout.slice(0, 200)}` },
      stderr,
    }
  }
  // OpenAPI keeps server data even when ok=false — always surface it.
  if (parsed.ok === false || parsed.error) {
    return {
      ok: false,
      data: parsed.data ?? null,
      error: errorOf(parsed, { code: 'CLI_ERROR', message: 'CLI 返回错误' }),
      stderr,
    }
  }
  return { ok: true, data: parsed.data ?? parsed, error: null, stderr }
}

/** Parse stdout JSON, tolerating leading noise lines. */
/**
 * Douyin item ids are 19-digit integers and exceed Number.MAX_SAFE_INTEGER;
 * plain JSON.parse would round their last digits. Quote long integer literals
 * before parsing so ids stay exact strings end to end.
 */
export function quoteBigInts(text) {
  return String(text).replace(/([:\[,]\s*)(-?\d{16,})(?=\s*[,\]}])/g, '$1"$2"')
}

export function parseJson(text) {
  if (!text) return null
  const trimmed = String(text).trim()
  if (!trimmed) return null
  try {
    return JSON.parse(quoteBigInts(trimmed))
  } catch {
    // Some commands may prefix logs; take the last brace-balanced chunk.
    const lines = trimmed.split('\n')
    for (let i = lines.length - 1; i >= 0; i--) {
      const candidate = lines.slice(i).join('\n')
      try {
        return JSON.parse(quoteBigInts(candidate))
      } catch {
        /* keep scanning */
      }
    }
    return null
  }
}

function isCliErrorShape(parsed) {
  return Boolean(parsed && (typeof parsed === 'object') && (parsed.error || parsed.ok === false))
}

function errorOf(parsed, fallback) {
  const err = parsed.error ?? {}
  const code = typeof err === 'string' ? err : (err.code ?? parsed.code ?? fallback.code)
  const message = typeof err === 'string' ? err : (err.message ?? err.msg ?? fallback.message)
  return {
    code,
    message,
    details: typeof err === 'object' && err.details ? err.details : undefined,
    logId: parsed.log_id ?? parsed.logid ?? parsed.LogID ?? undefined,
  }
}

/** Check whether the CLI binary is present; returns a human hint when not. */
export async function cliAvailability(cliPath) {
  if (!isResolvedCliPath(cliPath)) {
    return {
      available: false,
      hint: '未找到 douyin-open-cli。插件会自动尝试安装官方安装脚本（curl -fsSL https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/install.sh | sh），也可在插件配置 cliPath 指定二进制路径。',
    }
  }
  return { available: true, cliPath }
}

/** A resolved path is any concrete path; the bare command name is the fallback. */
export function isResolvedCliPath(path) {
  return typeof path === 'string' && path.length > 0 && path !== 'douyin-open-cli'
}
