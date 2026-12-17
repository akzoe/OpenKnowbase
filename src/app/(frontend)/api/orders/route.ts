import { orderResponse as json } from '@/packages/http/responses'
import { parseOrderPage, readerOrders } from '@/packages/payments/reader'
import { viewer } from '@/packages/identity/session'

const statusNames = {
  paid: 'COMPLETED',
  pending: 'PENDING',
  cancelled: 'CANCELED',
  refunded: 'REFUNDED',
}

export async function GET(request: Request) {
  try {
    const user = await viewer()
    if (!user || user.disabled) return json({ error: 'Sign in first' }, 401)
    const page = parseOrderPage(new URL(request.url).searchParams.get('page'))
    if (!page) return json({ error: 'Invalid page number' }, 400)

    const { orders, pagination } = await readerOrders(user.id, page)
    if (pagination.total && page > pagination.totalPages) {
      return json({ error: 'Order page out of range' }, 404)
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
    return json({ error: 'Couldn’t load the order' }, 500)
  }
}
