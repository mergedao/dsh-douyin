/**
 * dsh-douyin — host half.
 *
 * Registers the douyin_* agent tools (auth status/login/logout, video list
 * & text, user favorites, self update) backed by the official
 * douyin-open-cli binary. Auth is the only interactive step — the login
 * tool returns the QR image path for the agent to embed, per the official
 * skill's display rules.
 *
 * @module dsh-douyin
 */

import { resolveCliPath, cliAvailability } from './lib/cli.js'
import { ensureCliInstalled } from './lib/install.js'
import { buildToolDefinitions } from './lib/tools.js'
import { defaultLibraryDir } from './lib/store.js'
import { registerDouyinSkill } from './lib/skill.js'
import { installDouyinRemote } from './lib/remote.js'

export const name = 'dsh-douyin'

/**
 * `typert` must be ordered before this row: installDouyinRemote soft-gets it
 * to claim the `douyin/*` endpoints in the strict registry (the @Remote
 * marker path is dead across typert-protocol module copies). dsh-base always
 * mounts typert, so waiting on it is safe.
 */
export const inject = ['typert']

let z = null
try {
  const { createRequire } = await import('node:module')
  const { realpathSync } = await import('node:fs')
  try {
    const anchor = realpathSync(process.argv?.[1] ?? '')
    z = createRequire(anchor)('@deepseek-ai/schemastery')
    if (!z || typeof z.object !== 'function') z = null
  } catch { /* anchor unavailable → bundled copy */ }
  if (!z) z = (await import('@deepseek-ai/schemastery')).default
} catch (err) {
  throw new Error(`[dsh-douyin] schemastery 加载失败：${String(err?.message ?? err)}`)
}

export const Config = z.object({
  cliPath: z.string().description('douyin-open-cli 二进制路径；留空自动从 PATH 查找').default(''),
  authDir: z.string().description('可选：DOUYIN_OPEN_CLI_AUTH_DIR 绝对目录（沙箱无法写 Keychain 时用；含未加密凭据，勿入仓库）。留空用系统默认存储').default(''),
  libraryDir: z.string().description('本地内容库目录（videos.jsonl / favorites.jsonl / exports）。留空用 ~/.dsh-douyin').default(''),
  timeoutMs: z.number().description('CLI 命令超时（毫秒）').default(30_000),
}).description('抖音工作台配置')

/**
 * @param ctx - the Cordis plugin context.
 * @param config - validated row config.
 */
export function apply(ctx, config = {}) {
  const disposers = []

  const remote = {
    config,
    cliPath: null,
    env: config.authDir ? { DOUYIN_OPEN_CLI_AUTH_DIR: config.authDir } : {},
    timeoutMs: config.timeoutMs ?? 30_000,
    libraryDir: config.libraryDir || defaultLibraryDir(),
  }

  // Resolve the binary once at startup; auto-install from the official CDN
  // when missing, so a fresh profile boots into a working workbench. A task
  // keeps using one install.
  ctx.effect(() => {
    let cancelled = false
    ;(async () => {
      const log = (message) => ctx.logger?.info?.(`[dsh-douyin] ${message}`)
      const cliPath = await resolveCliPath(config.cliPath)
      if (cancelled) return
      remote.cliPath = cliPath
      let availability = await cliAvailability(cliPath)
      if (!availability.available && !config.cliPath) {
        const install = await ensureCliInstalled({ log })
        if (install.installed) {
          remote.cliPath = install.cliPath
          availability = await cliAvailability(install.cliPath)
        } else {
          ctx.logger?.warn?.(`[dsh-douyin] ${install.error?.message ?? availability.hint}`)
        }
      }
      if (availability.available) {
        ctx.logger?.info?.(`[dsh-douyin] douyin-open-cli at ${remote.cliPath}`)
      } else {
        ctx.logger?.warn?.(`[dsh-douyin] ${availability.hint}`)
      }
    })()
    return () => { cancelled = true }
  })

  // Agent tools (optional service — degrade gracefully).
  const tools = typeof ctx?.get === 'function' ? ctx.get('tools') : undefined
  if (tools && typeof tools.register === 'function') {
    for (const def of buildToolDefinitions(remote)) {
      const remove = tools.register(def)
      disposers.push(remove)
      ctx.effect(() => () => { try { remove() } catch { /* already gone */ } })
    }
  }

  ctx.on('dispose', () => {
    for (const dispose of disposers) {
      try { dispose() } catch { /* already disposed */ }
    }
    disposers.length = 0
  })

  // Packaged skill (optional service — degrade gracefully).
  const skills = typeof ctx?.get === 'function' ? ctx.get('skills') : undefined
  const removeSkill = registerDouyinSkill(skills)
  if (removeSkill) {
    disposers.push(removeSkill)
  }

  // Host Remote namespace `douyin` — the settings page's data channel.
  installDouyinRemote(ctx, remote)
}
