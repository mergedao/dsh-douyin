/**
 * dsh-douyin — raw CLI payload → canonical records.
 *
 * The official CLI is the only data channel, and its envelope may gain or
 * rename fields between versions. All shape tolerance lives here so tools and
 * the library stay on one canonical vocabulary.
 *
 * Canonical video:    { id, title, cover, createTime(ms), type, highQualityText }
 * Canonical favorite: { id, title, cover, collectTime(ms), author }
 *
 * IDs stay strings: Douyin item ids exceed Number.MAX_SAFE_INTEGER and would
 * lose digits if coerced to a JS number.
 *
 * @module lib/normalize.js
 */

const VIDEO_ARRAY_KEYS = ['videos', 'AwemeList', 'aweme_list', 'VideoList', 'list', 'Items', 'items']
const FAVORITE_ARRAY_KEYS = ['favorites', 'collects', 'Items', 'items', 'AwemeList', 'aweme_list', 'list']

function firstDefined(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && value !== '') return value
  }
  return null
}

/**
 * Accepts seconds, milliseconds or microseconds and returns milliseconds.
 * Favorites report microseconds (~1.7e15), videos milliseconds (~1.7e12).
 */
export function toMillis(value) {
  const n = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(n) || n <= 0) return null
  if (n > 1e14) return Math.round(n / 1000) // µs
  if (n < 1e12) return Math.round(n * 1000) // s
  return Math.round(n)
}

export function toId(value) {
  if (value === undefined || value === null || value === '') return null
  return String(value)
}

export function toText(value) {
  if (typeof value === 'string') return value.trim() || null
  if (value && typeof value === 'object') {
    // Cover-like objects: { url_list: [...] } / { url }
    return null
  }
  return null
}

export function coverOf(value) {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return null
  const list = value.url_list ?? value.UrlList ?? value.urlList ?? value.urls ?? value.url
  if (Array.isArray(list)) return typeof list[0] === 'string' ? list[0] : null
  if (typeof list === 'string') return list
  return null
}

/**
 * Find the record array in a CLI payload. v1.0.12 nests the business body one
 * level deeper (`data.data.AwemeList` / `data.data.Items`), so the lookup walks
 * down a few levels instead of only checking the top object.
 */
function arrayFrom(data, keys, depth = 3) {
  if (Array.isArray(data)) return data
  if (!data || typeof data !== 'object' || depth <= 0) return []
  for (const key of keys) {
    if (Array.isArray(data[key]) && data[key].length > 0) return data[key]
  }
  for (const nested of [data.data, data.Data, data.result, data.Result]) {
    const found = arrayFrom(nested, keys, depth - 1)
    if (found.length > 0) return found
  }
  return []
}

/** First related-user nickname (the CLI puts the author under RelatedUserInfo). */
function authorOf(raw) {
  const related = raw?.RelatedUserInfo ?? raw?.related_user_info ?? null
  if (related && typeof related === 'object') {
    for (const entry of Object.values(related)) {
      const name = toText(entry?.BaseInfo?.Nickname ?? entry?.BaseInfo?.NickName ?? entry?.base_info?.nickname)
      if (name) return name
    }
  }
  return toText(raw?.author ?? raw?.nickname ?? raw?.author_name ?? raw?.authorName)
}

/**
 * v1.0.12 item body: everything lives under `ItemInfo` —
 * `ItemInfo.BaseInfo` (id / title / create time) and `ItemInfo.VideoInfo.Cover`.
 * Older/simpler payloads put those fields at the top level, which still works.
 */
function partsOf(raw) {
  const info = raw?.ItemInfo ?? raw?.item_info ?? null
  const base = (info && typeof info === 'object')
    ? (info.BaseInfo ?? info.base_info ?? info)
    : raw
  const video = (info && typeof info === 'object' && (info.VideoInfo ?? info.video_info))
    ? (info.VideoInfo ?? info.video_info)
    : (raw?.VideoInfo ?? raw?.video_info ?? null)
  return { base, video }
}

export function normalizeVideo(raw = {}) {
  if (!raw || typeof raw !== 'object') return null
  const { base, video } = partsOf(raw)
  const id = toId(firstDefined(base.Id, base.id, base.item_id, base.aweme_id, base.video_id, raw.item_id, raw.aweme_id, raw.id))
  if (!id) return null
  return {
    id,
    title: toText(firstDefined(base.ItemTitle, base.Title, base.Desc, base.desc, raw.title, raw.desc, raw.caption)),
    cover: coverOf(firstDefined(video?.Cover, video?.cover, base.Cover, base.cover, raw.cover, raw.cover_url)),
    createTime: toMillis(firstDefined(
      base.CreateTime, base.create_time, base.createTime, base.publish_time, base.publishTime,
      raw.create_time, raw.createTime,
    )),
    type: toText(firstDefined(base.MediaType, base.media_type, raw.type)),
    author: authorOf(raw),
    highQualityText: toText(firstDefined(base.HighQualityText, base.high_quality_text, raw.high_quality_text)),
  }
}

export function normalizeFavorite(raw = {}) {
  if (!raw || typeof raw !== 'object') return null
  const { base, video } = partsOf(raw)
  const id = toId(firstDefined(base.Id, base.id, base.item_id, base.aweme_id, base.video_id, raw.item_id, raw.aweme_id, raw.id))
  if (!id) return null
  return {
    id,
    title: toText(firstDefined(base.ItemTitle, base.Title, base.Desc, base.desc, raw.title, raw.desc, raw.caption)),
    cover: coverOf(firstDefined(video?.Cover, video?.cover, base.Cover, base.cover, raw.cover, raw.cover_url)),
    collectTime: toMillis(firstDefined(base.CollectTime, base.collect_time, raw.collect_time, raw.collectTime, base.CreateTime, raw.create_time)),
    author: authorOf(raw),
  }
}

export function normalizeVideoList(data) {
  const items = arrayFrom(data, VIDEO_ARRAY_KEYS)
  return {
    videos: items.map(normalizeVideo).filter(Boolean),
    cursor: cursorOf(data),
  }
}

export function normalizeFavoriteList(data) {
  const items = arrayFrom(data, FAVORITE_ARRAY_KEYS)
  return {
    favorites: items.map(normalizeFavorite).filter(Boolean),
    cursor: cursorOf(data),
  }
}

/** Server cursor for the next page (`maxTime`), as a number when possible. */
export function cursorOf(data, depth = 3) {
  if (!data || typeof data !== 'object' || depth <= 0) return null
  const raw = firstDefined(data.cursor, data.Cursor, data.next_max_time, data.next_cursor, data.nextCursor)
  if (raw !== null) {
    const n = Number(raw)
    if (Number.isFinite(n) && n > 0) return n
  }
  const nested = cursorOf(data.data, depth - 1)
  return nested
}
