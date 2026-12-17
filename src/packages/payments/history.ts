import 'server-only'
import { requireRole, viewer } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'
import type { RefundStatus } from './lib/policy'

type Refund = { status: RefundStatus; reason: string; reviewNote: string | null }
type Entry = { action: string; at: string; actorId: number | null; detail: string | null }
type Summary = {
  reference: string
  sessionId: string | null
  paymentIntent: string | null
  requestId: number | null
  refundId: string | null
  refundStatus: RefundStatus | null
  reason: string | null
  reviewNote: string | null
  startsAt: string | null
  endsAt: string | null
  revokedAt: string | null
}

export async function buyerRefunds(references: string[]) {
  const buyer = await viewer()
  if (!buyer || !references.length) return new Map<string, Refund>()
  const db = await database()
  const rows = await db.prepare(`SELECT l.reference,l.refund_status AS status,l.reason,l.review_note AS reviewNote
    FROM payment_ledger l JOIN orders o ON o.reference=l.reference WHERE o.buyer_id=?
    AND l.refund_status IS NOT NULL AND l.reference IN (SELECT value FROM json_each(?))`)
    .bind(buyer.id, JSON.stringify(references)).all<Refund & { reference: string }>()
  return new Map(rows.results.map((row) => [row.reference, row]))
}

export async function adminTransactions(references: string[]) {
  await requireRole('admin')
  const result = new Map<string, Summary & { events: Entry[] }>()
  if (!references.length) return result
  const db = await database()
  const keys = JSON.stringify(references)
  const records = await db.prepare(`SELECT o.reference,l.session_id AS sessionId,l.payment_intent AS paymentIntent,
    (SELECT MAX(id) FROM audit_events WHERE action='refund.requested' AND target='orders:' || o.reference) AS requestId,
    l.refund_id AS refundId,l.refund_status AS refundStatus,l.reason,l.review_note AS reviewNote,
    g.starts_at AS startsAt,g.ends_at AS endsAt,g.revoked_at AS revokedAt
    FROM orders o LEFT JOIN payment_ledger l ON l.reference=o.reference LEFT JOIN grants g ON g.order_id=o.id
    WHERE o.reference IN (SELECT value FROM json_each(?))`).bind(keys).all<Summary>()
  for (const record of records.results) result.set(record.reference, { ...record, events: [] })
  const events = await db.prepare(`WITH refs AS (SELECT value FROM json_each(?))
    SELECT substr(target,8) AS reference,action,created_at AS at,actor_id AS actorId,reason AS detail,id
      FROM audit_events WHERE target IN (SELECT 'orders:' || value FROM refs)
    UNION ALL SELECT reference,action,created_at,actor_id,
      CASE WHEN event_id IS NULL THEN detail ELSE event_id || ' · ' || detail END,id
      FROM payment_events WHERE reference IN (SELECT value FROM refs) ORDER BY at,id`)
    .bind(keys).all<Entry & { reference: string }>()
  for (const row of events.results) result.get(row.reference)?.events.push(row)
  return result
}

export async function adminQueue() {
  await requireRole('admin')
  const db = await database()
  const rows = await db.prepare(`SELECT l.reference,l.updated_at AS at,
    COALESCE(l.issue,CASE l.refund_status WHEN 'requested' THEN '待审核退款' WHEN 'processing' THEN '等待渠道确认退款'
      WHEN 'failed' THEN '退款失败，需人工处理' ELSE '付款结果待核对' END) AS issue
    FROM payment_ledger l JOIN orders o ON o.reference=l.reference
    WHERE l.issue IS NOT NULL OR l.refund_status IN ('requested','processing','failed')
      OR (o.status='pending' AND (l.retry_at < (unixepoch()-600)*1000
        OR ((l.session_id IS NULL OR l.retry_at IS NULL) AND julianday(l.started_at)<julianday('now','-30 minutes'))))
    ORDER BY l.updated_at`).all<{ reference: string; issue: string; at: string }>()
  return rows.results
}
