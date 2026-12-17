import { OrderError, intent, validOrder, acceptedIntent } from './policy'

// Every statement in a transition uses the same order predicate. D1 executes the
// batch serially in one transaction. Change status last, so a competing action
// sees either the complete transition or no change at all.
export function audit(db: D1Database, actor: number, action: string, eligible: string,
  args: (string | number)[], reason: string | null = null) {
  return db.prepare(`INSERT INTO audit_events (actor_id, action, target, reason)
    SELECT ?, ?, 'orders:' || o.reference, ? FROM orders o WHERE ${eligible}`)
    .bind(actor, action, reason, ...args)
}

export const owned = `o.reference = ? AND o.buyer_id = ? AND o.provider = 'sandbox'
  AND EXISTS (SELECT 1 FROM users WHERE id = o.buyer_id AND disabled = 0)`

type Payment = { reference: string; buyer: number } & (
  | { provider: 'sandbox' }
  | { provider: 'airwallex'; sessionId: string; paymentIntent: string }
)

export async function confirmPayment(db: D1Database, payment: Payment) {
  const { reference, buyer } = payment
  if (payment.provider === 'sandbox') return confirmSandbox(db, reference, buyer)
  const { sessionId, paymentIntent } = payment
  const owned = `o.reference=? AND o.buyer_id=? AND o.provider='airwallex' AND EXISTS (
    SELECT 1 FROM payment_ledger WHERE reference=o.reference AND session_id=? AND payment_intent=?)`
  const eligible = `${owned} AND o.status='pending' AND o.paid_at IS NULL AND ${validOrder(acceptedIntent)}`
  const at = new Date().toISOString()
  await issueGrant(db, eligible, [reference, buyer, sessionId, paymentIntent], at, buyer, owned, [
    db.prepare(`UPDATE payment_ledger SET payment_intent=?,issue=NULL,updated_at=?
      WHERE reference=? AND session_id=? AND payment_intent IS NULL`)
      .bind(paymentIntent, at, reference, sessionId),
  ])
}

async function confirmSandbox(db: D1Database, reference: string, buyerId: number) {
  const args = [reference, buyerId]
  const now = new Date().toISOString()
  const eligible = `${owned} AND o.status = 'pending' AND o.paid_at IS NULL
    AND o.amount > 0 AND typeof(o.amount) = 'integer'
    AND EXISTS (SELECT 1 FROM audit_events WHERE actor_id = o.buyer_id
      AND action = 'order.create' AND target = 'orders:' || o.reference AND reason = ${intent})
    AND EXISTS (SELECT 1 FROM knowledge_bases b
      JOIN product_versions v ON v.id = b.effective_version_id AND v.base_id = b.id
      JOIN users creator ON creator.id = b.creator_id AND creator.disabled = 0 AND creator.role = 'creator'
      WHERE b.id = o.base_id AND b.creator_id <> o.buyer_id AND b.restricted = 0
        AND b.sale_blocked = 0 AND b.sale_status = 'active'
        AND v.id = o.version_id AND v.title = o.title AND v.status = 'approved'
        AND o.amount = CASE o.term_days WHEN 30 THEN v.price30 WHEN 365 THEN v.price365 END)`

  await issueGrant(db, eligible, args, now, buyerId, owned)
}

async function issueGrant(db: D1Database, eligible: string, args: (string | number)[],
  now: string, buyerId: number, owned: string, extra: D1PreparedStatement[] = []) {
  // Calculate the next period inside the write, including queued renewals. The
  // unique order_id constraint makes duplicate issuance roll back the entire batch.
  const batch = await db.batch([
    ...extra,
    audit(db, buyerId, 'order.confirm', eligible, args),
    db.prepare(`INSERT INTO grants (buyer_id, base_id, order_id, starts_at, ends_at)
      SELECT buyer_id, base_id, id, starts,
        strftime('%Y-%m-%dT%H:%M:%fZ', starts, '+' || term_days || ' days')
      FROM (SELECT o.*, MAX(?, COALESCE((SELECT MAX(g.ends_at) FROM grants g
        WHERE g.base_id = o.base_id AND g.buyer_id = o.buyer_id AND g.revoked_at IS NULL), '')) AS starts
        FROM orders o WHERE ${eligible})`)
      .bind(now, ...args),
    db.prepare(`UPDATE orders AS o SET status = 'paid', paid_at = ?, updated_at = ?
      WHERE ${eligible}`).bind(now, now, ...args),
    db.prepare(`SELECT o.id FROM orders o JOIN grants g ON g.order_id = o.id
      AND g.buyer_id = o.buyer_id AND g.base_id = o.base_id AND g.revoked_at IS NULL
      WHERE ${owned} AND o.status = 'paid' AND o.paid_at IS NOT NULL`).bind(...args),
  ])
  if (!batch.at(-1)?.results.length) throw new OrderError('订单当前无法支付。')
}
