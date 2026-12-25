import 'server-only'
import { requireRole } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'
import { compareStatement, type Comparison } from '@/packages/reconciliation/lib/compare'
import { airwallexStatement, period, reconciliationConfig, type BalanceEntry } from '@/packages/reconciliation/lib/channel'

export const reconciliationPath = '/admin/reconciliation'
const activeAdmin = `EXISTS (SELECT 1 FROM users WHERE id=? AND role='admin' AND disabled=0)`
const pageSize = 15

type Summary = ReturnType<typeof compareStatement>['summary'] & { currencies?: string[] }
type Run = { id: string; provider: 'stripe' | 'airwallex'; day: string; mode: 'live' | 'test'; actor: number; at: string; pages: number; summary: string | null; reviewed: number }
type Item = { id: number; snapshot: string; actor: number | null; note: string | null; at: string | null }

async function localOrders(db: D1Database, range: NonNullable<ReturnType<typeof period>>, entries: BalanceEntry[], scope: string) {
  const keys = new Set<string>()
  for (const entry of entries) {
    if (entry.kind === 'other') continue
    if (entry.intent) keys.add(entry.intent)
    if (entry.reference) keys.add(entry.reference)
    if (entry.kind === 'refund' && entry.sourceId) keys.add(entry.sourceId)
  }
  // UNION deduplicates overlapping matches. Keep candidates and ids on the outer side of
  // CROSS JOINs so SQLite looks up each key instead of scanning the transaction history;
  // the partial ledger indexes keep those lookups selective even when no row has a refund.
  const query = await db.prepare(`WITH ids AS (SELECT value FROM json_each(?1)),
    candidates(reference) AS (
      SELECT reference FROM orders WHERE paid_at>=?2 AND paid_at<?3
      UNION SELECT reference FROM orders WHERE status='refunded' AND updated_at>=?2 AND updated_at<?3
      UNION SELECT l.reference FROM payment_ledger l JOIN orders o ON o.reference=l.reference
        WHERE l.refund_status='succeeded' AND l.updated_at>=?2 AND l.updated_at<?3 AND o.status IS NOT 'refunded'
      UNION SELECT value FROM ids
      UNION SELECT reference FROM ids CROSS JOIN payment_ledger ON payment_intent=ids.value
      UNION SELECT reference FROM ids CROSS JOIN payment_ledger ON refund_id=ids.value
    )
    SELECT o.reference,o.amount,o.status,o.paid_at AS paidAt,
      CASE WHEN o.status='refunded' THEN o.updated_at
        WHEN l.refund_status='succeeded' THEN l.updated_at END AS refundedAt,
      l.payment_intent AS intent,l.refund_id AS refundId,l.refund_status AS refundStatus
    FROM candidates c CROSS JOIN orders o ON o.reference=c.reference
      CROSS JOIN payment_ledger l ON l.reference=c.reference
    WHERE o.provider='airwallex' AND l.channel_scope=?4
    ORDER BY o.id`).bind(JSON.stringify([...keys]), new Date(range.start * 1000).toISOString(),
    new Date(range.end * 1000).toISOString(), scope).all<NonNullable<Comparison['order']>>()
  return query.results
}

export async function runReconciliation(day: string) {
  const admin = await requireRole('admin', reconciliationPath)
  const range = period(day)
  const config = reconciliationConfig()
  if (!config || !range) return { error: 'invalid' } as const
  const { mode, scope, currencies } = config
  const id = crypto.randomUUID()
  try {
    const db = await database()
    const statement = await airwallexStatement(range, config).catch(() => null)
    const report = statement && compareStatement(range, statement.entries, await localOrders(db, range, statement.entries, scope))
    const batch = [db.prepare(`INSERT INTO reconciliation_runs(id,day,mode,actor_id,pages,summary,provider)
      SELECT ?,?,?,?,?,?,'airwallex' WHERE ${activeAdmin}`)
      .bind(id, day, mode, admin.id, statement?.pages ?? 0, report ? JSON.stringify({ ...report.summary, currencies }) : null, admin.id)]
    if (report) {
      for (let i = 0; i < report.rows.length; i += 200) {
        batch.push(db.prepare(`INSERT INTO reconciliation_items(run_id,difference,snapshot)
          SELECT ?,json_array_length(value,'$.issues')>0,value FROM json_each(?)
          WHERE EXISTS (SELECT 1 FROM reconciliation_runs WHERE id=?)`)
          .bind(id, JSON.stringify(report.rows.slice(i, i + 200)), id))
      }
    }
    const result = await db.batch(batch)
    if (result[0].meta.changes !== 1) return { error: 'failed' } as const
    return { id } as const
  } catch {
    return { error: 'failed' } as const
  }
}

export async function reviewDifference(runId: string, item: number, note: string) {
  const admin = await requireRole('admin', reconciliationPath)
  const reason = note.trim()
  if (!Number.isSafeInteger(item) || item < 1 || !reason || reason.length > 500) return false
  try {
    const db = await database()
    const result = await db.prepare(`INSERT INTO reconciliation_reviews(item_id,actor_id,note)
      SELECT id,?,? FROM reconciliation_items WHERE id=? AND run_id=? AND difference=1 AND ${activeAdmin}
      ON CONFLICT(item_id) DO NOTHING`).bind(admin.id, reason, item, runId, admin.id).run()
    return result.meta.changes === 1
  } catch {
    return false
  }
}

function readRun(run: Run) {
  return { ...run, summary: run.summary ? JSON.parse(run.summary) as Summary : null }
}

const runs = `SELECT id,provider,day,mode,actor_id AS actor,created_at AS at,pages,summary,
  (SELECT count(*) FROM reconciliation_items i JOIN reconciliation_reviews r ON r.item_id=i.id
    WHERE i.run_id=reconciliation_runs.id AND i.difference=1) AS reviewed
  FROM reconciliation_runs`

export async function reconciliationReport(runId: string, page: number, pending: boolean) {
  await requireRole('admin', reconciliationPath)
  const db = await database()
  const limit = pageSize + 1
  const offset = (page - 1) * pageSize
  if (!runId) {
    const result = await db.prepare(`${runs} ORDER BY rowid DESC LIMIT ? OFFSET ?`).bind(limit, offset).all<Run>()
    return { history: result.results.slice(0, pageSize).map(readRun), more: result.results.length > pageSize }
  }
  const run = await db.prepare(`${runs} WHERE id=?`).bind(runId).first<Run>()
  if (!run) return null
  const result = await db.prepare(`SELECT i.id,i.snapshot,r.note,r.actor_id AS actor,r.created_at AS at
    FROM reconciliation_items i LEFT JOIN reconciliation_reviews r ON r.item_id=i.id
    WHERE i.run_id=? ${pending ? 'AND i.difference=1 AND r.item_id IS NULL' : ''}
    ORDER BY i.difference DESC,i.id LIMIT ? OFFSET ?`).bind(runId, limit, offset).all<Item>()
  return {
    run: readRun(run), more: result.results.length > pageSize,
    items: result.results.slice(0, pageSize).map(({ snapshot, ...item }) => ({
      ...item, ...JSON.parse(snapshot) as Comparison,
    })),
  }
}

export { period, lastClosedDay, reconciliationConfig } from './lib/channel'
