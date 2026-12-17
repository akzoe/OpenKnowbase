import { reportTransactionFailure } from '@/packages/telemetry/events'
import { orderResponse } from '@/packages/http/responses'
import { checkPayment, orderReference } from '@/packages/payments/status'

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const reference = orderReference(...['order_number', 'reference', 'order', 'orderNumber'].flatMap(key => params.getAll(key)))
  if (!reference) return orderResponse({ error: 'Invalid order number' }, 400)
  try {
    const { order, uncertain } = await checkPayment(reference)
    if (!order) return orderResponse({ error: 'You don’t have access to this order' }, 401)
    if (uncertain || (order.status === 'paid' && order.provider !== 'sandbox' && (!order.startsAt || !order.endsAt))) {
      return orderResponse({ error: 'Couldn’t confirm payment or reading access. Check again later.' }, 503)
    }
    if (order.status === 'paid') {
      const current = order.startsAt && order.endsAt && Date.parse(order.endsAt) > Date.now()
      return orderResponse({
        status: 'completed',
        returnTo: current ? `/kb-profile/${order.baseId}` : '/orders/lookup',
      })
    }
    if (order.status === 'pending') return orderResponse({ status: 'pending' })
    return orderResponse({ status: 'failed', failureReason: order.status === 'refunded' ? 'refunded' : 'canceled' })
  } catch {
    reportTransactionFailure('query', reference)
    return orderResponse({ error: 'Couldn’t load the order' }, 500)
  }
}
