import { reportTransactionFailure } from '@/lib/transaction-log'
import { orderResponse } from '@/lib/account-api'
import { checkPayment, orderReference } from '../../../../payment/receipt'

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const reference = orderReference(...['order_number', 'reference', 'order', 'orderNumber'].flatMap(key => params.getAll(key)))
  if (!reference) return orderResponse({ error: '订单号无效' }, 400)
  try {
    const { order, uncertain } = await checkPayment(reference)
    if (!order) return orderResponse({ error: '无法访问此订单' }, 401)
    if (uncertain || (order.status === 'paid' && order.provider !== 'sandbox' && (!order.startsAt || !order.endsAt))) {
      return orderResponse({ error: '暂时无法确认支付和阅读权限，请稍后查询' }, 503)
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
    return orderResponse({ error: '加载订单失败' }, 500)
  }
}
