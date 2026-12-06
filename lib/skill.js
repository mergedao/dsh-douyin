/**
 * dsh-douyin — register the packaged workbench skill in DSH's native
 * skill catalog, mirroring dsh-hyperliquid's approach: read SKILL.md,
 * strip the frontmatter, and register with explicit metadata so the
 * catalog entry carries a precise description and trigger.
 *
 * @module lib/skill.js
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const skillUrl = new URL('../skills/douyin-workbench/SKILL.md', import.meta.url)
const source = readFileSync(skillUrl, 'utf8')
const content = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim()

export function registerDouyinSkill(skills) {
  if (typeof skills?.register !== 'function') return null
  return skills.register({
    name: 'douyin-workbench',
    description: '抖音工作台：用 douyin_* 工具完成抖音账号的内容工作——扫码登录、增量建库（douyin_library_sync）、检索（douyin_library_query）、节奏体检（douyin_library_stats）、选题库导出（douyin_library_export），底层是官方 douyin-open-cli。',
    whenToUse: '用户提到抖音账号数据、自己的作品/收藏、内容复盘、选题整理、文案资产、发布节奏时使用；登录抖音相关操作也用它。',
    source: 'bundled',
    path: fileURLToPath(skillUrl),
    content,
  })
}
