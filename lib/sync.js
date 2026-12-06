/**
 * dsh-douyin — incremental page walk.
 *
 * `video list` / `user favorites` are cursor-paged: the server cursor is the
 * next exclusive upper bound, and the lower bound must stay fixed for the whole
 * walk. Both APIs accept ≤30 items per call, so a full library needs a serial
 * loop, never parallel requests.
 *
 * This module is transport-free: callers pass `fetchPage`, which keeps the
 * paging logic testable without a logged-in CLI.
 *
 * @module lib/sync.js
 */

/**
 * @param {object} opts
 * @param {(q: {count: number, minTime: number, maxTime: number}) => Promise<{ok: boolean, error?: object, data?: any}>} opts.fetchPage
 * @param {(data: any) => {items: any[], cursor: number|null}} opts.normalize
 * @param {number} [opts.count] - page size, 1–30 (server cap)
 * @param {number} [opts.minTime] - inclusive lower bound, unchanged across pages
 * @param {number} [opts.maxTime] - exclusive upper bound for the first page
 * @param {number} [opts.maxPages] - hard stop
 * @param {(items: any[]) => void} [opts.onPage] - called per page, before the next request
 * @returns {Promise<{ok: boolean, pages: number, scanned: number, stoppedReason: string, nextMaxTime: number, error: object|null}>}
 */
export async function walkPages({
  fetchPage,
  normalize,
  count = 30,
  minTime = 0,
  maxTime = Date.now(),
  maxPages = 20,
  onPage,
}) {
  const pageSize = Math.min(30, Math.max(1, Number(count) || 30))
  const pagesLimit = Math.max(1, Number(maxPages) || 20)
  let cursor = maxTime
  let pages = 0
  let scanned = 0
  let stoppedReason = 'max-pages'

  while (pages < pagesLimit) {
    const reply = await fetchPage({ count: pageSize, minTime, maxTime: cursor })
    if (!reply?.ok) {
      return { ok: false, pages, scanned, stoppedReason: 'error', nextMaxTime: cursor, error: reply?.error ?? { code: 'SYNC_FAILED', message: '分页请求失败' } }
    }
    pages += 1
    const { items, cursor: serverCursor } = normalize(reply.data)
    scanned += items.length
    onPage?.(items, reply.data)

    const oldest = items.reduce((min, item) => {
      const t = item.createTime ?? item.collectTime
      return typeof t === 'number' && t > 0 && t < min ? t : min
    }, Number.POSITIVE_INFINITY)

    let next = serverCursor
    if (!next && Number.isFinite(oldest)) next = oldest
    if (!next) { stoppedReason = 'no-cursor'; break }
    // The upper bound is exclusive: reusing it would re-fetch the same page.
    if (next >= cursor) { stoppedReason = 'stalled'; break }
    cursor = next
    if (items.length < pageSize && !serverCursor) { stoppedReason = 'short-page'; break }
  }

  return { ok: true, pages, scanned, stoppedReason, nextMaxTime: cursor, error: null }
}
