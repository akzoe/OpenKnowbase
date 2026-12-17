import 'server-only'
import { viewer } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'
import { OrderError, type RefundStatus } from '@/packages/payments/lib/policy'
import { ManualReview, paymentFailure } from '@/packages/payments/lib/retries'
import * as airwallex from '@/packages/airwallex'

export type Transaction = {
  reference: string
  buyer: number
  title: string
  amount: number
  status: string
  provider: string
  scope: string | null
  sessionId: string | null
  startedAt: string | null
  paymentIntent: string | null
  refundId: string | null
  refundStatus: RefundStatus | null
  reviewedAt: string | null
  approved: number
  retryAt: number | null
}

export const now = () => new Date().toISOString()
export const activeAdmin = `EXISTS (SELECT 1 FROM users WHERE id=? AND role='admin' AND disabled=0)`
export async function transaction(reference: string, owner?: number) {
  const db = await database()
  const row = await db.prepare(`SELECT o.reference,o.title,o.buyer_id AS buyer,o.amount,o.status,o.provider,
    l.channel_scope AS scope,l.started_at AS startedAt,l.session_id AS sessionId,l.payment_intent AS paymentIntent,
    l.refund_id AS refundId,l.refund_status AS refundStatus,l.reviewed_at AS reviewedAt,l.retry_at AS retryAt,
    EXISTS (SELECT 1 FROM audit_events a WHERE a.target='orders:' || o.reference AND a.action='refund.processing'
      AND a.actor_id=l.reviewer_id AND a.actor_id<>o.buyer_id AND a.reason=l.review_note
      AND a.id>(SELECT MAX(id) FROM audit_events WHERE target=a.target AND action='refund.requested')
      AND l.reviewed_at IS NOT NULL AND o.paid_at IS NOT NULL) AS approved
    FROM orders o LEFT JOIN payment_ledger l ON l.reference=o.reference
    WHERE o.reference=? AND (? IS NULL OR o.buyer_id=?)`)
    .bind(reference, owner ?? null, owner ?? null).first<Transaction>()
  if (!row) throw new OrderError('没有可操作的订单。')
  return row
}

export async function myOrder(reference: string) {
  const buyer = await viewer()
  if (!buyer) throw new OrderError('请先登录。')
  return transaction(reference, buyer.id)
}

export function checkAirwallex(order: Transaction) {
  if (order.provider !== 'airwallex' || !airwallex.airwallexEnabled() || order.scope !== airwallex.airwallexScope()) {
    throw new OrderError('支付渠道或商户不匹配，请核对原单。')
  }
}

export async function event(reference: string | null, action: string, detail: string, actor: number | null = null,
  eventId: string | null = null) {
  const db = await database()
  await db.prepare(`INSERT INTO payment_events(reference,action,detail,actor_id,event_id)
    VALUES (?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING`).bind(reference, action, detail, actor, eventId).run()
}

export async function monitored<T>(reference: string, action: string, task: () => Promise<T>): Promise<T> {
  try {
    return await task()
  } catch (error) {
    const { manual, detail } = paymentFailure(error)
    try {
      const db = await database()
      await db.batch([
        db.prepare('INSERT INTO payment_events(reference,action,detail) VALUES (?,?,?)')
          .bind(reference, `${action}.error`, detail),
        db.prepare(`INSERT INTO payment_ledger(reference,issue,updated_at)
          SELECT reference,?,? FROM orders WHERE reference=?
          ON CONFLICT(reference) DO UPDATE SET issue=excluded.issue,updated_at=excluded.updated_at,
            retry_at=CASE WHEN ? THEN NULL ELSE retry_at END`)
          .bind(detail, now(), reference, Number(manual)),
      ])
    } catch {
      console.error('payment.storage_unavailable', action, reference)
    }
    throw new OrderError(detail)
  }
}

export function safeRetry(start: string | null) {
  const age = start ? Date.now() - Date.parse(start) : NaN
  if (!(age >= 0 && age < 23 * 3600_000)) {
    throw new ManualReview('已超过安全重试时限，请按订单号向渠道核对，勿重复发起。')
  }
}
