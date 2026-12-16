import 'server-only'
import { requireRole, viewer } from '@/lib/auth'
import { database } from '@/lib/cms'
import { acceptedIntent, intent, issueGrant, OrderError, sandboxEnabled } from '@/lib/commerce'
import { ManualReview, paymentFailure, processDue, type Outcome } from '@/lib/payment-retries'
import * as airwallex from '@/lib/airwallex'

export { adminQueue, adminTransactions, buyerRefunds } from '@/lib/transaction-history'

export type RefundStatus = 'requested' | 'processing' | 'rejected' | 'failed' | 'succeeded'
type Transaction = {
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

const now = () => new Date().toISOString()
const activeAdmin = `EXISTS (SELECT 1 FROM users WHERE id=? AND role='admin' AND disabled=0)`
const validOrder = (proof: string) => `o.amount>0 AND typeof(o.amount)='integer' AND o.term_days IN (30,365)
  AND EXISTS (SELECT 1 FROM audit_events WHERE actor_id=o.buyer_id
    AND action='order.create' AND target='orders:' || o.reference AND ${proof})`

async function transaction(reference: string, owner?: number) {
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

async function myOrder(reference: string) {
  const buyer = await viewer()
  if (!buyer) throw new OrderError('请先登录。')
  return transaction(reference, buyer.id)
}

function checkAirwallex(order: Transaction) {
  if (order.provider !== 'airwallex' || !airwallex.airwallexEnabled() || order.scope !== airwallex.airwallexScope()) {
    throw new OrderError('支付渠道或商户不匹配，请核对原单。')
  }
}

async function event(reference: string | null, action: string, detail: string, actor: number | null = null,
  eventId: string | null = null) {
  const db = await database()
  await db.prepare(`INSERT INTO payment_events(reference,action,detail,actor_id,event_id)
    VALUES (?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING`).bind(reference, action, detail, actor, eventId).run()
}

async function monitored<T>(reference: string, action: string, task: () => Promise<T>): Promise<T> {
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

function safeRetry(start: string | null) {
  const age = start ? Date.now() - Date.parse(start) : NaN
  if (!(age >= 0 && age < 23 * 3600_000)) {
    throw new ManualReview('已超过安全重试时限，请按订单号向渠道核对，勿重复发起。')
  }
}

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

type Notification = Awaited<ReturnType<typeof airwallex.verifyEvent>>

async function syncPayment(order: Transaction, notification?: Notification): Promise<Outcome> {
  checkAirwallex(order)
  const { reference, buyer } = order
  if (!order.startedAt) throw new OrderError('支付单尚未建立，请核对原单。')
  const notifiedSession = notification?.type.startsWith('checkout_session.') ? notification.objectId : null
  const notifiedIntent = notification?.type.startsWith('payment_intent.') ? notification.objectId : null
  const sessionId = order.sessionId ?? notifiedSession ?? await airwallex.findSession(reference, order.startedAt)
  if (!sessionId) {
    safeRetry(order.startedAt)
    if (notification) throw new OrderError('暂未找到原支付单，请核对原单。')
    return 'deferred'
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
    return 'resolved'
  }
  if (session.status === 'ACTIVE' && order.status === 'pending') return 'deferred'
  if (session.status !== 'COMPLETED' || !session.paymentIntent) throw new ManualReview('渠道付款信息不完整。')
  const status = await airwallex.getPaymentStatus({
    paymentIntent: session.paymentIntent, reference, amount: order.amount,
  })
  if (status !== 'SUCCEEDED') {
    if (order.status !== 'pending') throw new ManualReview('原支付流水状态不一致，请人工核对。')
    if (order.retryAt === null) return 'manual'
    const failed = notification?.type === 'payment_intent.payment_failed' ||
      ['REQUIRES_PAYMENT_METHOD', 'CANCELLED'].includes(status)
    if (!failed && ['PENDING', 'PENDING_REVIEW', 'REQUIRES_CUSTOMER_ACTION'].includes(status)) return 'deferred'
    const issue = failed ? '异步付款失败，请核对原单。' : '异步付款状态异常，请人工核对原单。'
    await db.prepare(`UPDATE payment_ledger SET issue=?,updated_at=?,retry_at=NULL WHERE reference=?
      AND EXISTS (SELECT 1 FROM orders WHERE reference=? AND status='pending')`)
      .bind(issue, now(), reference, reference).run()
    return 'manual'
  }
  if (order.status === 'refunded') {
    if (order.refundId) {
      const refund = await airwallex.getRefund(order.refundId)
      if (refund.id !== order.refundId || !['ACCEPTED', 'SETTLED'].includes(refund.status) || refund.paymentIntent !== order.paymentIntent ||
          refund.reference !== reference || refund.amount !== order.amount || refund.currency !== 'CNY') {
        throw new OrderError('已退款订单的渠道结果不一致，请人工核对。')
      }
    } else throw new ManualReview('已退款订单缺少退款编号。')
    return 'resolved'
  }
  const owned = `o.reference=? AND o.buyer_id=? AND o.provider='airwallex' AND EXISTS (
    SELECT 1 FROM payment_ledger WHERE reference=o.reference AND session_id=? AND payment_intent=?)`
  const eligible = `${owned} AND o.status='pending' AND o.paid_at IS NULL AND ${validOrder(acceptedIntent)}`
  const at = now()
  await issueGrant(db, eligible, [reference, buyer, sessionId, session.paymentIntent], at, buyer, owned, [
    db.prepare(`UPDATE payment_ledger SET payment_intent=?,issue=NULL,updated_at=?
      WHERE reference=? AND session_id=? AND payment_intent IS NULL`)
      .bind(session.paymentIntent, at, reference, sessionId),
  ])
  return 'resolved'
}

export async function syncBuyerPayment(reference: string) {
  const order = await myOrder(reference)
  if (order.provider !== 'airwallex' || order.status !== 'pending' || !order.startedAt) return
  checkAirwallex(order)
  await monitored(reference, 'payment', () => syncPayment(order))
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

async function syncRefund(order: Transaction, notifiedId?: string, initial = false): Promise<Outcome> {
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

export async function reconcileDuePayments() {
  if (!airwallex.airwallexEnabled()) throw new OrderError('支付渠道未配置。')
  return processDue(async (reference, refund) => {
    const order = await transaction(reference)
    checkAirwallex(order)
    if (refund) return order.refundStatus === 'processing' ? syncRefund(order) : 'resolved'
    if (order.status !== 'pending') return 'resolved'
    return syncPayment(order)
  })
}

export async function reconcileOrder(reference: string) {
  const admin = await requireRole('admin')
  const order = await transaction(reference)
  if (order.provider !== 'sandbox') checkAirwallex(order)
  await event(reference, 'reconcile.start', '人工核对原交易', admin.id)
  await monitored(reference, 'reconcile', async () => {
    if (order.refundStatus === 'processing' || order.refundStatus === 'failed') await syncRefund(order)
    else {
      const result = await syncPayment(order)
      if (result !== 'resolved') return
      const db = await database()
      await db.prepare(`UPDATE payment_ledger SET issue=NULL WHERE reference=?
        AND (refund_status IS NULL OR refund_status IN ('rejected','succeeded'))`).bind(reference).run()
    }
    await event(reference, 'reconcile.checked', '已查询渠道结果', admin.id)
  })
}

export async function processAirwallexEvent(notification: Notification) {
  const { reference, type, objectId, id } = notification
  const payment = ['checkout_session.created', 'checkout_session.completed', 'checkout_session.cancelled',
    'payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.cancelled'].includes(type)
  if (!payment && !['refund.received', 'refund.accepted', 'refund.settled', 'refund.failed'].includes(type)) return
  const db = await database()
  if (await db.prepare('SELECT 1 FROM payment_events WHERE event_id=?').bind(id).first()) return
  if (!reference || !/^[0-9a-f]{32}$/.test(reference)) {
    await event(null, 'webhook.unmatched', id)
    throw new OrderError('缺少有效的渠道订单号。')
  }
  const order = await transaction(reference)
  checkAirwallex(order)
  await monitored(reference, 'webhook', async () => {
    if (payment) await syncPayment(order, notification)
    else await syncRefund(order, objectId)
    await event(reference, type, objectId, null, id)
  })
}
