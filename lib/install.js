/**
 * dsh-douyin — automatic douyin-open-cli installation.
 *
 * The official CLI is the only data channel, but it is a separate binary that
 * users forget to install. This module installs it on demand from the official
 * CDN installer (same source the douyin-open-cli skill documents), so a fresh
 * profile boots into a working workbench without manual steps.
 *
 * @module lib/install.js
 */

import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { promisify } from 'node:util'
import { resolveCliPath } from './cli.js'

const execFileAsync = promisify(execFile)

/** Official installer, same prefix the CLI skill's install guide uses. */
export const DOUYIN_INSTALL_URL = 'https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/install.sh'

function homeDir() {
  try {
    return homedir()
  } catch {
    return '.'
  }
}

/**
 * Make sure the CLI binary exists; install it from the official CDN when not.
 *
 * @param {object} [opts]
 * @param {number} [opts.timeoutMs] - per-step network/install timeout
 * @param {(message: string) => void} [opts.log] - progress callback
 * @returns {Promise<{installed: boolean, cliPath: string|null, alreadyInstalled: boolean, error?: object}>}
 */
export async function ensureCliInstalled({ timeoutMs = 240_000, log = () => {} } = {}) {
  const resolved = await resolveCliPath('')
  if (resolved && resolved !== 'douyin-open-cli') {
    return { installed: true, cliPath: resolved, alreadyInstalled: true }
  }

  const home = homeDir()
  const stateDir = join(home, '.dsh-douyin')
  const tmp = join(stateDir, `cli-install-${Date.now()}.sh`)
  log('douyin-open-cli 未找到，正在从官方源自动安装…')
  try {
    await fs.mkdir(stateDir, { recursive: true })
    await execFileAsync('curl', ['-fsSL', DOUYIN_INSTALL_URL, '-o', tmp], { timeout: timeoutMs })
    await execFileAsync('sh', [tmp], { timeout: timeoutMs })
    await fs.rm(tmp, { force: true })
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    return {
      installed: false,
      cliPath: null,
      alreadyInstalled: false,
      error: { code: 'CLI_INSTALL_FAILED', message: `自动安装失败：${String(err?.message ?? err).slice(0, 200)}` },
    }
  }

  const after = await resolveCliPath('')
  if (after && after !== 'douyin-open-cli') {
    log(`douyin-open-cli 安装完成：${after}`)
    return { installed: true, cliPath: after, alreadyInstalled: false }
  }
  return {
    installed: false,
    cliPath: null,
    alreadyInstalled: false,
    error: { code: 'CLI_INSTALL_UNVERIFIED', message: '安装脚本执行完成，但未在常见目录找到 douyin-open-cli；可手动安装：curl -fsSL https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/install.sh | sh' },
  }
}
