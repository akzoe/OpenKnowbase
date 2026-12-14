import { orderResponse as json } from '@/lib/account-api'
import { parseOrderPage, readerOrders } from '@/lib/account-orders'
import { viewer } from '@/lib/auth'

const statusNames = {
  paid: 'COMPLETED',
  pending: 'PENDING',
  cancelled: 'CANCELED',
  refunded: 'REFUNDED',
}

export async function GET(request: Request) {
  try {
    const user = await viewer()
    if (!user || user.disabled) return json({ error: '请先登录' }, 401)
    const page = parseOrderPage(new URL(request.url).searchParams.get('page'))
    if (!page) return json({ error: '页码无效' }, 400)

    const { orders, pagination } = await readerOrders(user.id, page)
    if (pagination.total && page > pagination.totalPages) {
      return json({ error: '订单页码超出范围' }, 404)
    }
    // Preserve the original public API's order vocabulary and CNY major units.
    return json({
      orders: orders.map((order) => ({
        id: String(order.id),
        orderNumber: order.reference,
        type: 'PURCHASE',
        status: statusNames[order.status],
        amount: order.amount / 100,
        currency: 'CNY',
        paymentMethod: order.provider,
        targetId: String(order.baseId),
        targetType: 'KB',
        targetTitle: order.title,
        termDays: order.termDays,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        completedAt: order.paidAt ?? null,
        returnTo: `/kb-profile/${order.baseId}`,
        canContinuePay: order.canContinuePay,
      })),
      pagination,
    })
  } catch {
    return json({ error: '加载订单失败' }, 500)
  }
}
