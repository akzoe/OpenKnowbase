import { reportTransactionFailure } from '@/packages/telemetry/events'
import { revalidatePath } from 'next/cache'
import { buyerReceipt, cancelOrder, OrderError } from '@/packages/payments/orders'
import { sameOrigin } from '@/packages/http/origin'
import { orderResponse } from '@/packages/http/responses'

export async function POST(request: Request) {
  if (!sameOrigin(request)) return orderResponse({ error: 'Invalid request origin' }, 403)
  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || !('orderNumber' in body) ||
      typeof body.orderNumber !== 'string' || Object.keys(body).length !== 1) {
    return orderResponse({ error: 'Invalid order number' }, 400)
  }
  const reference = body.orderNumber.trim()
  if (!/^[a-zA-Z0-9-]{1,128}$/.test(reference)) return orderResponse({ error: 'Invalid order number' }, 400)
  try {
    if (!(await buyerReceipt(reference))) return orderResponse({ error: 'You don’t have access to this order' }, 401)
    await cancelOrder(reference)
    revalidatePath('/account/orders')
    revalidatePath('/payment/qr')
    return orderResponse({ success: true, status: 'CANCELED' })
  } catch (error) {
    reportTransactionFailure('cancel', reference)
    return orderResponse({ error: 'This order can’t be canceled right now' }, error instanceof OrderError ? 409 : 500)
  }
}
