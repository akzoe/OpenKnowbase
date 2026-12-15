import { orderResponse } from '@/lib/account-api'
import { buyerReceipt } from '@/lib/commerce'

export async function GET(request: Request) {
  const reference = new URL(request.url).searchParams.get('order_number')?.trim()
  if (!reference || reference.length > 128) return orderResponse({ error: '订单号无效' }, 400)
  try {
    const order = await buyerReceipt(reference)
    if (!order) return orderResponse({ error: '无法访问此订单' }, 401)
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
    return orderResponse({ error: '加载订单失败' }, 500)
  }
}
