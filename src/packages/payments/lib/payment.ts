import { orderResponse } from '@/packages/http/responses'
import { beginPayment } from '@/packages/payments/start'

export async function paymentResponse(orderNumber: string, status = 200) {
  const result = await beginPayment(orderNumber)
  if (result.checkout) return orderResponse({ ok: true, ...result }, status)
  return orderResponse({ ok: false, error: result.error, paymentUrl: result.paymentUrl }, result.status)
}
