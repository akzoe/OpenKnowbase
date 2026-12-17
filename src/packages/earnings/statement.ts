import { sandboxEnabled } from '@/packages/payments/mode'
import 'server-only'
import { requireRole, requireUser } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'

export type Terms = { id: number; bps: number; at: string }
export type StatementItem = {
  id: number; reference: string; provider: string; title: string; at: string; bps: number
  gross: number; creatorAmount: number; platformAmount: number; kind: 'sale' | 'refund'
}

export function percent(bps: number) {
  return `${Number((bps / 100).toFixed(2))}%`
}

export function fen(value: number) {
  return `${value < 0 ? '−' : ''}¥${(Math.abs(value) / 100).toFixed(2)}`
}

export function parseShare(value: string) {
  const match = /^(0|[1-9]\d{0,2})(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!match) return null
  const bps = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return bps <= 10000 ? bps : null
}

async function latestTerms(creator: number) {
  return (await database()).prepare(`SELECT id,share_bps AS bps,created_at AS at FROM creator_terms
    WHERE creator_id=? ORDER BY id DESC LIMIT 1`).bind(creator).first<Terms>()
}

export async function myTerms() {
  return latestTerms((await requireUser('/creator-onboarding')).id)
}

export async function setTerms(creator: number, expected: number, rate: string, reason: string) {
  const admin = await requireRole('admin')
  const bps = parseShare(rate)
  if (bps === null || !reason.trim() || reason.trim().length > 300) return false
  const result = await (await database()).prepare(`INSERT INTO creator_terms(creator_id,actor_id,share_bps,reason)
    SELECT u.id,a.id,?,? FROM users u JOIN users a ON a.id=? AND a.role='admin' AND a.disabled=0
    WHERE u.id=? AND u.role IN ('creator','reader') AND u.disabled=0
      AND u.creator_requested=0
      AND COALESCE((SELECT MAX(id) FROM creator_terms WHERE creator_id=u.id),0)=?`)
    .bind(bps, reason.trim(), admin.id, creator, expected).run()
  return result.meta.changes > 0
}

const balance = `WITH lines AS (
  SELECT e.id,e.creator_amount,e.gross,e.platform_amount,l.refund_status,l.issue FROM revenue_entries e
    JOIN order_shares s ON s.order_id=e.order_id JOIN orders o ON o.id=e.order_id
    LEFT JOIN payment_ledger l ON l.reference=o.reference WHERE s.creator_id=?1
      AND ((?2=1 AND o.provider='sandbox') OR (?2=0 AND o.provider IN ('airwallex','stripe')))
), totals AS (
  SELECT COALESCE(MAX(id),0) AS throughEntry,COALESCE(SUM(creator_amount),0) AS earned,
    COALESCE(SUM(gross),0) AS gross,COALESCE(SUM(platform_amount),0) AS platform,
    COUNT(*) FILTER (WHERE issue IS NOT NULL OR refund_status IN ('requested','processing','failed')) AS unsettled,
    COALESCE((SELECT SUM(amount) FROM creator_settlements WHERE creator_id=?1 AND ?2=0),0) AS paid
  FROM lines
)`

type Balance = { throughEntry: number; earned: number; gross: number; platform: number; unsettled: number; paid: number }

export async function recordSettlement(creator: number, through: number, amount: number, receipt: string) {
  const admin = await requireRole('admin')
  if (process.env.OKB_ENV !== 'production' || process.env.OKB_LOCAL === '1' ||
      !Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(through) || through < 1 ||
      !/^[A-Za-z0-9_-]{6,80}$/.test(receipt)) return false
  const result = await (await database()).prepare(`${balance}
    INSERT INTO creator_settlements(creator_id,actor_id,through_entry,amount,receipt)
      SELECT u.id,a.id,t.throughEntry,t.earned-t.paid,?3 FROM totals t
      JOIN users u ON u.id=?1 AND u.role='creator' AND u.disabled=0
      JOIN users a ON a.id=?4 AND a.role='admin' AND a.disabled=0
      WHERE t.throughEntry=?5 AND t.earned-t.paid=?6 AND t.unsettled=0
        AND NOT EXISTS (SELECT 1 FROM orders o JOIN knowledge_bases b ON b.id=o.base_id
          WHERE b.creator_id=u.id AND o.provider IN ('airwallex','stripe') AND o.status IN ('paid','refunded')
          AND NOT EXISTS (SELECT 1 FROM order_shares WHERE order_id=o.id))
      ON CONFLICT DO NOTHING`).bind(creator, 0, receipt, admin.id, through, amount).run()
  return result.meta.changes > 0
}

async function statement(creator: number, sandbox: boolean, before: number) {
  const db = await database()
  const simulated = Number(sandbox)
  const [terms, totals, entries, settlements] = await Promise.all([
    latestTerms(creator),
    db.prepare(`${balance} SELECT * FROM totals`).bind(creator, simulated).first<Balance>(),
    db.prepare(`SELECT e.id,o.reference,o.provider,o.title,e.created_at AS at,s.share_bps AS bps,e.kind,e.gross,
      e.creator_amount AS creatorAmount,e.platform_amount AS platformAmount
      FROM order_shares s JOIN orders o ON o.id=s.order_id JOIN revenue_entries e ON e.order_id=o.id
      WHERE s.creator_id=? AND ${sandbox ? "o.provider='sandbox'" : "o.provider IN ('airwallex','stripe')"}
        AND e.id<? ORDER BY e.id DESC LIMIT 21`)
      .bind(creator, before).all<StatementItem>(),
    db.prepare(`SELECT id,amount,created_at AS at,through_entry AS throughEntry FROM creator_settlements
      WHERE creator_id=? AND ?=0 ORDER BY id DESC LIMIT 20`).bind(creator, simulated)
      .all<{ id: number; amount: number; at: string; throughEntry: number }>(),
  ])
  if (!totals) throw new Error('无法读取收益')
  return { terms, totals, settlements: settlements.results, entries: entries.results.slice(0, 20),
    next: entries.results.length > 20 ? entries.results[19].id : null }
}

export async function myStatement(before: number) {
  const sandbox = sandboxEnabled()
  const user = await requireRole('creator', '/creator-earnings')
  return statement(user.id, sandbox, before)
}

export async function adminStatement(creator: number, before: number) {
  const sandbox = sandboxEnabled()
  await requireRole('admin')
  const db = await database()
  const user = await db.prepare(`SELECT id,COALESCE(display_name,username) AS name,role,disabled,creator_requested AS requested
    FROM users WHERE id=? AND role IN ('reader','creator')`).bind(creator)
    .first<{ id: number; name: string | null; role: 'creator' | 'reader'; disabled: number; requested: number }>()
  if (!user) return null
  const missing = await db.prepare(`SELECT COUNT(*) AS total FROM orders o JOIN knowledge_bases b ON b.id=o.base_id
    WHERE b.creator_id=? AND o.provider IN ('airwallex','stripe') AND o.status IN ('paid','refunded') AND NOT EXISTS
    (SELECT 1 FROM order_shares WHERE order_id=o.id)`).bind(creator).first<number>('total')
  const [sheet, receipts, agreement] = await Promise.all([
    statement(creator, sandbox, before),
    db.prepare(`SELECT id,receipt FROM creator_settlements WHERE creator_id=? AND ?=0 ORDER BY id DESC LIMIT 20`)
      .bind(creator, Number(sandbox)).all<{ id: number; receipt: string }>(),
    db.prepare('SELECT id,reason FROM creator_terms WHERE creator_id=? ORDER BY id DESC LIMIT 1')
      .bind(creator).first<{ id: number; reason: string }>(),
  ])
  return { user, missing, ...sheet, basis: agreement?.id === sheet.terms?.id ? agreement?.reason : null,
    receipts: receipts.results }
}
