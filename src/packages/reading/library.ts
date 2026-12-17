import 'server-only'

import { database } from '@/packages/storage/server'
import type { Grant, Order } from '@/payload-types'

const week = 7 * 24 * 60 * 60 * 1000

type LibraryRow = Pick<Grant, 'startsAt' | 'endsAt' | 'revokedAt' | 'createdAt'> & {
  baseId: number
  title: string
  cover: string | null
  status: Order['status']
  available: number
  onSale: number
  price30: number
  price365: number
  openedAt: string | null
  noteId: number | null
  noteTitle: string | null
  updates: number
}

// The query orders each base's grants by start time. Adjacent renewals extend the
// displayed expiry only. They never grant access across a gap or a refund.
function entryForBase(rows: LibraryRow[], now: number) {
  const periods: { row: LibraryRow; end: number }[] = []
  for (const row of rows) {
    if (row.status !== 'paid') continue
    const start = Date.parse(row.startsAt)
    const end = Math.min(Date.parse(row.endsAt), row.revokedAt ? Date.parse(row.revokedAt) : Infinity)
    if (!(end > start && end > now)) continue
    const previous = periods.at(-1)
    if (previous && previous.end === start) previous.end = end
    else periods.push({ row, end })
  }

  const period = periods[0]
  const row = period?.row ?? rows[rows.length - 1]
  const active = Boolean(period && Date.parse(row.startsAt) <= now)
  const readable = active && Boolean(row.available)
  const recent = readable && row.noteId && row.openedAt
    ? { id: row.noteId, title: row.noteTitle, openedAt: row.openedAt }
    : null
  const expired = !period && row.status === 'paid' && !row.revokedAt
  const expiring = active && period.end - now <= week
  const state = !row.available ? 'restricted'
    : !period ? (expired ? 'expired' : 'revoked')
    : !active ? 'scheduled'
    : expiring ? 'expiring' : 'active'
  const renew = Boolean(row.onSale && row.available && (expired || expiring) && periods.length <= 1)
  const updates = readable ? row.updates : 0
  const group = recent ? 0 : readable && expiring ? 1 : updates ? 2 : readable ? 3 : 4
  return {
    baseId: row.baseId,
    title: row.title,
    cover: row.cover && /^\/covers\/[\w-]+\.svg$/.test(row.cover) ? row.cover : null,
    state,
    readable,
    recent,
    updates,
    endsAt: period ? new Date(period.end).toISOString() : row.endsAt,
    startsAt: row.startsAt,
    queued: periods.slice(1).map(({ row, end }) => ({ start: row.startsAt, end: new Date(end).toISOString() })),
    terms: renew ? [
      { days: 30, amount: row.price30 },
      { days: 365, amount: row.price365 },
    ].filter(({ amount }) => amount > 0) : [],
    group,
    sortTime: recent ? -Date.parse(recent.openedAt) : group === 1 ? period.end : -Date.parse(row.createdAt),
  } as const
}

export async function readerLibrary(buyer: number, now = Date.now()) {
  const db = await database()
  const { results } = await db.prepare(`
    SELECT g.base_id AS baseId, g.starts_at AS startsAt, g.ends_at AS endsAt,
      g.revoked_at AS revokedAt, g.created_at AS createdAt, o.status,
      COALESCE(v.title, o.title) AS title, b.cover, v.id IS NOT NULL AS available,
      b.sale_status = 'active' AND b.sale_blocked = 0 AND c.disabled = 0 AND c.id <> g.buyer_id AS onSale,
      v.price30, v.price365, h.opened_at AS openedAt, n.id AS noteId, n.title AS noteTitle,
      (SELECT count(*) FROM notes fresh WHERE fresh.base_id = v.base_id
        AND fresh.status = 'published' AND fresh.restricted = 0
        AND fresh.published_at > COALESCE(h.opened_at, g.starts_at)) AS updates
    FROM grants g
    JOIN orders o ON o.id = g.order_id AND o.buyer_id = g.buyer_id AND o.base_id = g.base_id
    LEFT JOIN knowledge_bases b ON b.id = g.base_id AND b.restricted = 0
    LEFT JOIN product_versions v ON v.id = b.effective_version_id AND v.base_id = b.id AND v.status = 'approved'
    LEFT JOIN users c ON c.id = b.creator_id
    LEFT JOIN reading_history h ON h.reader_id = g.buyer_id AND h.base_id = v.base_id
    LEFT JOIN notes n ON n.id = h.note_id AND n.base_id = h.base_id AND n.restricted = 0
      AND (n.status = 'published' OR (n.status = 'withdrawn' AND n.published_at < n.withdrawn_at
        AND g.starts_at < n.withdrawn_at))
    WHERE g.buyer_id = ? ORDER BY g.base_id, g.starts_at, g.id
  `).bind(buyer).all<LibraryRow>()
  const byBase = new Map<number, LibraryRow[]>()
  for (const row of results) {
    const rows = byBase.get(row.baseId) ?? []
    rows.push(row)
    byBase.set(row.baseId, rows)
  }
  return Array.from(byBase.values(), (rows) => entryForBase(rows, now))
    .sort((a, b) => a.group - b.group || a.sortTime - b.sortTime)
}
