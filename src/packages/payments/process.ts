import 'server-only'
import { requireRole } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'
import { OrderError } from '@/packages/payments/lib/policy'
import { processDue } from '@/packages/payments/lib/retries'
import { transaction, checkAirwallex, event, monitored } from '@/packages/payments/lib/transaction'
import { syncPayment, type Notification } from './lib/checkout'
import { syncRefund } from './lib/refunds'
import * as airwallex from '@/packages/airwallex'

export { startCheckout, syncBuyerPayment, cancelCheckout } from './lib/checkout'
export { requestRefund, reviewRefund } from './lib/refunds'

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
