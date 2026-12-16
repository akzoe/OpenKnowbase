import { reportTransactionFailure } from '@/lib/transaction-log'
import { revalidatePath } from 'next/cache'
import { buyerReceipt, cancelOrder, OrderError } from '@/lib/commerce'
import { sameOrigin } from '@/lib/site-origin'
import { orderResponse } from '@/lib/account-api'

export async function POST(request: Request) {
  if (!sameOrigin(request)) return orderResponse({ error: '请求来源无效' }, 403)
  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || !('orderNumber' in body) ||
      typeof body.orderNumber !== 'string' || Object.keys(body).length !== 1) {
    return orderResponse({ error: '订单号无效' }, 400)
  }
  const reference = body.orderNumber.trim()
  if (!/^[a-zA-Z0-9-]{1,128}$/.test(reference)) return orderResponse({ error: '订单号无效' }, 400)
  try {
    if (!(await buyerReceipt(reference))) return orderResponse({ error: '无法访问此订单' }, 401)
    await cancelOrder(reference)
    revalidatePath('/account/orders')
    revalidatePath('/payment/qr')
    return orderResponse({ success: true, status: 'CANCELED' })
  } catch (error) {
    reportTransactionFailure('cancel', reference)
    return orderResponse({ error: '订单当前无法取消' }, error instanceof OrderError ? 409 : 500)
  }
}
