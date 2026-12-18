import 'server-only'
import { database } from '@/packages/storage/server'
import { OrderError, validOrder, intent } from '@/packages/payments/lib/policy'
import { confirmPayment } from '@/packages/payments/lib/grant'
import { ManualReview, type Outcome } from '@/packages/payments/lib/retries'
import { type Transaction, now, transaction, myOrder, checkAirwallex, event, monitored, safeRetry } from '@/packages/payments/lib/transaction'
import * as airwallex from '@/packages/airwallex'

export async function startCheckout(reference: string) {
  const order = await myOrder(reference)
  checkAirwallex(order)
  if (order.status !== 'pending') throw new OrderError('订单已结束。')
  const db = await database()
  const at = now()
  const reserved = await db.prepare(`UPDATE payment_ledger SET started_at=COALESCE(started_at,?),
    retry_at=CASE WHEN started_at IS NULL THEN ? ELSE retry_at END
    WHERE reference=? AND channel_scope=? AND (started_at IS NULL OR (session_id IS NOT NULL AND retry_at IS NOT NULL))
    AND EXISTS (SELECT 1 FROM orders o JOIN knowledge_bases b ON b.id=o.base_id
      JOIN product_versions v ON v.id=b.effective_version_id AND v.base_id=b.id
      JOIN users c ON c.id=b.creator_id AND c.disabled=0 AND c.role='creator'
      JOIN order_shares s ON s.order_id=o.id AND s.creator_id=c.id AND s.terms_id IS NOT NULL
      WHERE o.reference=payment_ledger.reference AND o.buyer_id=? AND o.status='pending' AND o.provider='airwallex'
        AND ${validOrder(`reason=${intent}`)} AND b.sale_status='active' AND b.restricted=0 AND b.sale_blocked=0 AND c.id<>o.buyer_id
        AND v.status='approved' AND v.id=o.version_id AND v.title=o.title
        AND o.amount=CASE o.term_days WHEN 30 THEN v.price30 ELSE v.price365 END
        AND EXISTS (SELECT 1 FROM users WHERE id=o.buyer_id AND disabled=0))
    RETURNING session_id AS id`).bind(at, Date.now() + 300_000, reference, order.scope, order.buyer)
    .first<{ id: string | null }>()
  if (!reserved) throw new OrderError('商品已变更或原单待人工核对，请重新确认。')
  return monitored(reference, 'checkout', async () => {
    if (reserved.id) {
      const original = await airwallex.getSession(reserved.id)
      checkSession(order, original, reserved.id)
      if (!original.url || original.status !== 'ACTIVE') throw new OrderError('原支付单已结束，请核对订单状态。')
      return original.url
    }
    const session = await airwallex.createSession({ reference, title: order.title, amount: order.amount })
    const stored = await db.prepare(`UPDATE payment_ledger SET session_id=?,issue=NULL,updated_at=?
      WHERE reference=? AND (session_id IS NULL OR session_id=?)
        AND EXISTS (SELECT 1 FROM orders WHERE reference=? AND status='pending')`)
      .bind(session.id, now(), reference, session.id, reference).run()
    if (!stored.meta.changes) throw new OrderError('支付单不匹配，请核对原单。')
    await event(reference, 'checkout.created', session.id, order.buyer)
    return session.url
  })
}

function checkSession(order: Transaction, session: Awaited<ReturnType<typeof airwallex.getSession>>, id: string) {
  if (session.id !== id || session.reference !== order.reference || session.currency !== 'CNY' ||
      session.amount !== order.amount || (order.paymentIntent && order.paymentIntent !== session.paymentIntent)) {
    throw new ManualReview('渠道订单号、币种或金额不一致，请人工核对。')
  }
}

export type Notification = Awaited<ReturnType<typeof airwallex.verifyEvent>>

export async function syncPayment(order: Transaction, notification?: Notification): Promise<Outcome> {
  return (await syncPaymentDetail(order, notification)).outcome
}

async function syncPaymentDetail(order: Transaction, notification?: Notification) {
  checkAirwallex(order)
  const { reference, buyer } = order
  if (!order.startedAt) throw new OrderError('支付单尚未建立，请核对原单。')
  const notifiedSession = notification?.type.startsWith('checkout_session.') ? notification.objectId : null
  const notifiedIntent = notification?.type.startsWith('payment_intent.') ? notification.objectId : null
  const sessionId = order.sessionId ?? notifiedSession ?? await airwallex.findSession(reference, order.startedAt)
  if (!sessionId) {
    safeRetry(order.startedAt)
    if (notification) throw new OrderError('暂未找到原支付单，请核对原单。')
    return { outcome: 'deferred' as Outcome, payable: true }
  }
  if (notifiedSession && notifiedSession !== sessionId) throw new ManualReview('支付会话不匹配。')
  const session = await airwallex.getSession(sessionId)
  checkSession(order, session, sessionId)
  if (notifiedIntent && session.paymentIntent !== notifiedIntent) throw new OrderError('支付流水尚未匹配。')
  const db = await database()
  if (!order.sessionId) {
    const linked = await db.prepare(`UPDATE payment_ledger SET session_id=? WHERE reference=?
      AND started_at IS NOT NULL AND (session_id IS NULL OR session_id=?)`).bind(sessionId, reference, sessionId).run()
    if (!linked.meta.changes) throw new OrderError('支付单绑定冲突。')
  }
  if ((session.status === 'EXPIRED' || session.status === 'CANCELLED') && !session.paymentIntent) {
    await closeUnpaid(order, sessionId)
    return { outcome: 'resolved' as Outcome, payable: false }
  }
  if (session.status === 'ACTIVE' && order.status === 'pending') return { outcome: 'deferred' as Outcome, payable: true }
  if (session.status !== 'COMPLETED' || !session.paymentIntent) throw new ManualReview('渠道付款信息不完整。')
  const status = await airwallex.getPaymentStatus({
    paymentIntent: session.paymentIntent, reference, amount: order.amount,
  })
  if (status !== 'SUCCEEDED') {
    if (order.status !== 'pending') throw new ManualReview('原支付流水状态不一致，请人工核对。')
    if (order.retryAt === null) return { outcome: 'manual' as Outcome, payable: false }
    const failed = notification?.type === 'payment_intent.payment_failed' ||
      ['REQUIRES_PAYMENT_METHOD', 'CANCELLED'].includes(status)
    if (!failed && ['PENDING', 'PENDING_REVIEW', 'REQUIRES_CUSTOMER_ACTION'].includes(status)) return { outcome: 'deferred' as Outcome, payable: false }
    const issue = failed ? '异步付款失败，请核对原单。' : '异步付款状态异常，请人工核对原单。'
    await db.prepare(`UPDATE payment_ledger SET issue=?,updated_at=?,retry_at=NULL WHERE reference=?
      AND EXISTS (SELECT 1 FROM orders WHERE reference=? AND status='pending')`)
      .bind(issue, now(), reference, reference).run()
    return { outcome: 'manual' as Outcome, payable: false }
  }
  if (order.status === 'refunded') {
    if (order.refundId) {
      const refund = await airwallex.getRefund(order.refundId)
      if (refund.id !== order.refundId || !['ACCEPTED', 'SETTLED'].includes(refund.status) || refund.paymentIntent !== order.paymentIntent ||
          refund.reference !== reference || refund.amount !== order.amount || refund.currency !== 'CNY') {
        throw new OrderError('已退款订单的渠道结果不一致，请人工核对。')
      }
    } else throw new ManualReview('已退款订单缺少退款编号。')
    return { outcome: 'resolved' as Outcome, payable: false }
  }
  await confirmPayment(db, { reference, buyer, provider: 'airwallex', sessionId, paymentIntent: session.paymentIntent })
  return { outcome: 'resolved' as Outcome, payable: false }
}

export async function syncBuyerPayment(reference: string) {
  const order = await myOrder(reference)
  if (order.provider !== 'airwallex' || order.status !== 'pending' || !order.startedAt) return null
  checkAirwallex(order)
  return monitored(reference, 'payment', () => syncPaymentDetail(order))
}

async function closeUnpaid(order: Transaction, sessionId: string | null) {
  const db = await database()
  const condition = `reference=? AND buyer_id=? AND provider='airwallex' AND status='pending' AND paid_at IS NULL
    AND ${sessionId ? 'EXISTS (SELECT 1 FROM payment_ledger WHERE reference=orders.reference AND session_id=?)'
    : 'NOT EXISTS (SELECT 1 FROM payment_ledger WHERE reference=orders.reference AND started_at IS NOT NULL)'}`
  const args = [order.reference, order.buyer, ...(sessionId ? [sessionId] : [])]
  const [, , result] = await db.batch([
    db.prepare(`INSERT INTO audit_events(actor_id,action,target) SELECT buyer_id,'order.cancel','orders:' || reference
      FROM orders WHERE ${condition}`).bind(...args),
    db.prepare(`UPDATE orders SET status='cancelled',updated_at=? WHERE ${condition}`).bind(now(), ...args),
    db.prepare(`SELECT id FROM orders WHERE reference=? AND status='cancelled'`).bind(order.reference),
  ])
  if (!result.results.length) throw new OrderError('订单状态已改变，请先核对。')
}

export async function cancelCheckout(reference: string) {
  const order = await myOrder(reference)
  checkAirwallex(order)
  if (order.status === 'cancelled') return
  if (order.status !== 'pending') throw new OrderError('订单已结束。')
  await monitored(reference, 'cancel', async () => {
    if (!order.sessionId) return closeUnpaid(order, null)
    try {
      await airwallex.cancelSession(order.sessionId)
    } catch {
      await syncPayment(order)
      if ((await transaction(reference)).status === 'cancelled') return
      throw new OrderError('支付状态已改变，未能取消。请核对原单。')
    }
    await syncPayment(order)
    if ((await transaction(reference)).status !== 'cancelled') throw new OrderError('渠道未确认取消，请先查单。')
  })
}
