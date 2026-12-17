import { syncPayment } from './checkout'
import 'server-only'
import { requireRole } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'
import { OrderError, sandboxEnabled, type RefundStatus } from '@/packages/payments/lib/policy'
import { ManualReview, type Outcome } from '@/packages/payments/lib/retries'
import { type Transaction, now, activeAdmin, transaction, myOrder, checkAirwallex, monitored, safeRetry } from '@/packages/payments/lib/transaction'
import * as airwallex from '@/packages/airwallex'

function reasonText(reason: string) {
  const text = reason.trim()
  if (!text || text.length > 500) throw new OrderError('请填写 1 至 500 字的原因。')
  return text
}

export async function requestRefund(reference: string, reason: string) {
  const order = await myOrder(reference)
  if (order.provider !== 'sandbox') checkAirwallex(order)
  const db = await database()
  const [, updated] = await db.batch([
    db.prepare(`INSERT INTO payment_ledger(reference) SELECT reference FROM orders
      WHERE reference=? AND buyer_id=? AND status='paid' AND provider='sandbox' ON CONFLICT(reference) DO NOTHING`)
      .bind(reference, order.buyer),
    db.prepare(`UPDATE payment_ledger SET refund_status='requested',reason=?,reviewer_id=NULL,
      review_note=NULL,reviewed_at=NULL,updated_at=? WHERE reference=?
      AND (refund_status IS NULL OR refund_status='rejected') AND EXISTS (
        SELECT 1 FROM orders o JOIN users u ON u.id=o.buyer_id AND u.disabled=0
        WHERE o.reference=payment_ledger.reference AND o.buyer_id=? AND o.status='paid' AND o.paid_at IS NOT NULL
          AND o.provider IN ('sandbox','airwallex'))`).bind(reasonText(reason), now(), reference, order.buyer),
  ])
  if (!updated.meta.changes) throw new OrderError('订单当前无法申请退款。')
}

export async function reviewRefund(reference: string, decision: 'approve' | 'reject', reason: string, requestId: number) {
  const admin = await requireRole('admin')
  if (!Number.isSafeInteger(requestId) || requestId < 1) throw new OrderError('请刷新申请记录。')
  if (decision !== 'approve' && decision !== 'reject') throw new OrderError('请选择审核结果。')
  const order = await transaction(reference)
  if (order.provider !== 'sandbox') checkAirwallex(order)
  else if (decision === 'approve' && !sandboxEnabled()) throw new OrderError('模拟退款未开放。')
  const db = await database()
  const at = now()
  const updated = await db.prepare(`UPDATE payment_ledger SET refund_status=?,reviewer_id=?,review_note=?,
    reviewed_at=?,updated_at=?,retry_at=?,retry_count=0 WHERE reference=? AND refund_status='requested' AND ${activeAdmin}
    AND ?=(SELECT MAX(id) FROM audit_events WHERE action='refund.requested' AND target='orders:' || payment_ledger.reference)
    AND EXISTS (SELECT 1 FROM orders o WHERE o.reference=payment_ledger.reference AND o.status='paid'
      AND o.buyer_id<>? AND (o.provider='sandbox' OR (o.provider='airwallex' AND payment_intent IS NOT NULL)))`)
    .bind(decision === 'approve' ? 'processing' : 'rejected', admin.id, reasonText(reason), at, at,
      decision === 'approve' && order.provider === 'airwallex' ? Date.now() + 300_000 : null,
      reference, admin.id, requestId, admin.id).run()
  if (!updated.meta.changes) throw new OrderError('申请已处理或当前无法审核。')
  if (decision === 'approve') await monitored(reference, 'refund', async () => syncRefund(await transaction(reference), undefined, true))
}

async function recoverRefund(order: Transaction, paymentIntent: string, initial: boolean) {
  const { reference, amount } = order
  const input = { reference, paymentIntent, amount }
  if (!initial) {
    const existing = await airwallex.findRefund(input)
    if (existing) return existing
  }
  if (order.refundStatus !== 'processing' || order.retryAt === null) {
    throw new ManualReview('退款已停止重发，请人工核对原单。')
  }
  safeRetry(order.reviewedAt)
  const db = await database()
  const at = Date.now()
  const reserved = await db.prepare(`UPDATE payment_ledger SET refund_busy_until=?
    WHERE reference=? AND refund_status='processing' AND refund_id IS NULL AND payment_intent=?
      AND reviewed_at=? AND retry_at IS NOT NULL AND (refund_busy_until IS NULL OR refund_busy_until<=?)
      AND EXISTS (SELECT 1 FROM orders WHERE reference=? AND provider='airwallex' AND status='paid' AND amount=?)`)
    .bind(at + 60_000, reference, paymentIntent, order.reviewedAt, at, reference, amount).run()
  if (!reserved.meta.changes) throw new Error('Refund already in progress')
  safeRetry(order.reviewedAt)
  return airwallex.createRefund(input)
}

export async function syncRefund(order: Transaction, notifiedId?: string, initial = false): Promise<Outcome> {
  const { reference, paymentIntent, amount, refundStatus } = order
  if (refundStatus === 'succeeded' && notifiedId === order.refundId) return syncPayment(order)
  if (!order.approved || order.status !== 'paid' || (refundStatus !== 'processing' && refundStatus !== 'failed')) {
    throw new ManualReview('渠道退款缺少匹配的审核记录。')
  }
  let status: RefundStatus = 'succeeded'
  let refundId: string | null = null
  let issue: string | null = null
  if (order.provider === 'sandbox') {
    if (!sandboxEnabled()) throw new OrderError('模拟退款未开放。')
  } else {
    checkAirwallex(order)
    if (!paymentIntent) throw new ManualReview('缺少支付流水。')
    const id = notifiedId ?? order.refundId
    const refund = id ? await airwallex.getRefund(id) : await recoverRefund(order, paymentIntent, initial)
    if (refund.reference !== reference || refund.paymentIntent !== paymentIntent || refund.amount !== amount ||
        refund.currency !== 'CNY' || (id && refund.id !== id) || (order.refundId && refund.id !== order.refundId)) {
      throw new ManualReview('渠道退款流水、币种或金额不一致，请人工核对。')
    }
    refundId = refund.id
    if (refund.status === 'FAILED') {
      status = 'failed'
      issue = '退款未成功，请联系渠道核对。'
    } else if (refund.status === 'RECEIVED') {
      status = 'processing'
    } else if (!['ACCEPTED', 'SETTLED'].includes(refund.status)) throw new ManualReview('渠道退款状态异常，请人工核对。')
  }
  const db = await database()
  const result = await db.prepare(`UPDATE payment_ledger SET refund_id=?,refund_status=?,issue=?,updated_at=?,
      retry_at=CASE WHEN ? THEN retry_at ELSE NULL END,refund_busy_until=NULL
    WHERE reference=? AND (refund_id IS NULL OR refund_id=?) AND refund_status IN ('processing','failed')
      AND (refund_status<>'failed' OR ?<>'processing')`)
    .bind(refundId, status, issue, now(), Number(status === 'processing' && !issue), reference, refundId, status).run()
  if (!result.meta.changes) {
    const current = await transaction(reference)
    if (current.refundStatus !== 'succeeded' || current.refundId !== refundId) throw new OrderError('退款状态冲突。')
    return 'resolved'
  }
  return issue ? 'manual' : status === 'processing' ? 'deferred' : 'resolved'
}
