/**
 * dsh-douyin — content-side analysis.
 *
 * Honest scope: the CLI exposes no plays / likes / completion numbers, so this
 * is a content and cadence analysis (what was published, when, with what
 * wording), not a performance report. Everything here is pure and testable.
 *
 * @module lib/analyze.js
 */

const CJK = /[\u4e00-\u9fff]+/g
const LATIN = /[a-z][a-z0-9]{2,}/gi
const TAG = /#([^\s#，。！？,!.?]+)/g

const STOP_WORDS = new Set([
  '我们', '你们', '他们', '这个', '那个', '这些', '那些', '什么', '怎么', '为什么',
  '可以', '就是', '不是', '没有', '真的', '一个', '自己', '现在', '大家', '今天',
  '因为', '所以', '但是', '如果', '还是', '已经', '需要', '时候', '感觉', '知道',
  '这样', '那样', '一下', '其实', '然后', '而且', '或者', '还有', '所有', '非常',
  '特别', '一定', '应该', '可能', '一直', '开始', '最后', '第一', '第二',
])

function rowsOf(value) {
  return Array.isArray(value) ? value : [...(value?.values?.() ?? [])]
}

function timeOf(row) {
  return row?.createTime ?? row?.collectTime ?? 0
}

function monthOf(ms) {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return null
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Count keyword candidates in a set of texts: CJK bigrams + whole short runs + latin words. */
export function extractKeywords(texts, { limit = 20, minCount = 2 } = {}) {
  const counts = new Map()
  const bump = (word) => {
    if (!word || STOP_WORDS.has(word) || word.length < 2) return
    counts.set(word, (counts.get(word) ?? 0) + 1)
  }
  for (const text of texts) {
    if (!text) continue
    for (const run of String(text).match(CJK) ?? []) {
      if (run.length === 1) continue
      for (let i = 0; i < run.length - 1; i += 1) bump(run.slice(i, i + 2))
      if (run.length >= 3 && run.length <= 6) bump(run)
    }
    for (const word of String(text).match(LATIN) ?? []) bump(word.toLowerCase())
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= minCount)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word, count]) => ({ word, count }))
}

/** Hashtags used across titles + texts. */
export function extractTags(texts, { limit = 15 } = {}) {
  const counts = new Map()
  for (const text of texts) {
    for (const match of String(text ?? '').matchAll(TAG)) {
      const tag = match[1].trim()
      if (tag) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag, count]) => ({ tag, count }))
}

function longestGapDays(times) {
  const sorted = times.filter((t) => Number.isFinite(t) && t > 0).sort((a, b) => a - b)
  let longest = 0
  for (let i = 1; i < sorted.length; i += 1) {
    longest = Math.max(longest, sorted[i] - sorted[i - 1])
  }
  return sorted.length > 1 ? Math.round(longest / 86_400_000) : 0
}

/** Aggregate the stored library. */
export function libraryStats(input, { keywordLimit = 20 } = {}) {
  const videos = rowsOf(input.videos)
  const favorites = rowsOf(input.favorites)
  const videoTimes = videos.map(timeOf).filter((t) => t > 0)
  const withText = videos.filter((row) => row.highQualityText)
  const months = new Map()
  for (const t of videoTimes) {
    const month = monthOf(t)
    if (month) months.set(month, (months.get(month) ?? 0) + 1)
  }
  const titleLengths = videos.map((row) => (row.title ?? '').length).filter((n) => n >= 0)
  const texts = videos.flatMap((row) => [row.title, row.highQualityText]).filter(Boolean)
  const firstAt = videoTimes.length ? Math.min(...videoTimes) : null
  const lastAt = videoTimes.length ? Math.max(...videoTimes) : null

  return {
    videoCount: videos.length,
    favoriteCount: favorites.length,
    textCoverage: {
      withText: withText.length,
      missing: videos.length - withText.length,
      rate: videos.length ? Number((withText.length / videos.length).toFixed(3)) : 0,
    },
    span: {
      firstAt,
      lastAt,
      days: firstAt && lastAt ? Math.round((lastAt - firstAt) / 86_400_000) : 0,
      longestGapDays: longestGapDays(videoTimes),
    },
    months: [...months.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, count]) => ({ month, count })),
    titleLength: {
      average: titleLengths.length
        ? Number((titleLengths.reduce((sum, n) => sum + n, 0) / titleLengths.length).toFixed(1))
        : 0,
      shortest: titleLengths.length ? Math.min(...titleLengths) : 0,
      longest: titleLengths.length ? Math.max(...titleLengths) : 0,
    },
    mediaTypes: countBy(videos, 'type'),
    topKeywords: extractKeywords(texts, { limit: keywordLimit }),
    topTags: extractTags(texts),
  }
}

function countBy(rows, key) {
  const counts = new Map()
  for (const row of rows) {
    const value = row[key]
    if (!value) continue
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count }))
}
