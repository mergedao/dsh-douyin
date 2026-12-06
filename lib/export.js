/**
 * dsh-douyin — library export (markdown / csv / json).
 *
 * Pure formatters; the tool layer owns file placement. Timestamps are rendered
 * in local time because exports are read by the account owner, not machines.
 *
 * @module lib/export.js
 */

function timeOf(row) {
  return row?.createTime ?? row?.collectTime ?? null
}

export function formatDate(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const d = new Date(ms)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

const CSV_COLUMNS = [
  ['id', 'id'],
  ['title', '标题'],
  ['date', '时间'],
  ['author', '作者'],
  ['type', '类型'],
  ['text', '文案'],
  ['cover', '封面'],
]

export function toCsv(rows, { includeText = true } = {}) {
  const columns = includeText ? CSV_COLUMNS : CSV_COLUMNS.filter(([key]) => key !== 'text')
  const lines = [columns.map(([, label]) => csvCell(label)).join(',')]
  for (const row of rows) {
    lines.push(columns.map(([key]) => {
      if (key === 'date') return csvCell(formatDate(timeOf(row)))
      if (key === 'text') return csvCell(row.highQualityText ?? '')
      return csvCell(row[key] ?? '')
    }).join(','))
  }
  return lines.join('\n') + '\n'
}

export function toJson(rows, { includeText = true } = {}) {
  const clean = rows.map((row) => {
    const { highQualityText, ...rest } = row
    return includeText ? { ...rest, highQualityText: highQualityText ?? null } : rest
  })
  return JSON.stringify(clean, null, 2) + '\n'
}

export function toMarkdown(rows, { kind = 'videos', includeText = true, title = null } = {}) {
  const label = kind === 'favorites' ? '收藏库' : '作品库'
  const heading = title ?? `抖音${label}`
  const out = [`# ${heading}`, '', `> 共 ${rows.length} 条 · 导出于 ${formatDate(Date.now())} · 数据来自 douyin-open-cli`, '']
  if (!rows.length) {
    out.push('_库中暂无记录，先运行 douyin_library_sync。_', '')
    return out.join('\n')
  }
  for (const row of rows) {
    const when = formatDate(timeOf(row))
    const who = row.author ? ` · ${row.author}` : ''
    out.push(`## ${when || '时间未知'}${who}`)
    out.push('')
    out.push(`**${row.title || '（无标题）'}**`)
    out.push('')
    if (includeText && row.highQualityText) {
      out.push(row.highQualityText, '')
    }
    out.push(`\`item_id: ${row.id}\``, '')
  }
  return out.join('\n')
}

export function renderExport(rows, { format = 'markdown', kind = 'videos', includeText = true, title = null } = {}) {
  if (format === 'csv') return { text: toCsv(rows, { includeText }), extension: 'csv', mime: 'text/csv' }
  if (format === 'json') return { text: toJson(rows, { includeText }), extension: 'json', mime: 'application/json' }
  return { text: toMarkdown(rows, { kind, includeText, title }), extension: 'md', mime: 'text/markdown' }
}
