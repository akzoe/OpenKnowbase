import { orderResponse } from '@/lib/account-api'
import { viewer } from '@/lib/auth'
import { sameOrigin } from '@/lib/site-origin'
import { orderReference } from '../../../../payment/receipt'
import { paymentResponse } from '../payment'

export { retiredFeature as GET } from '@/lib/retired-api'

export async function POST(request: Request) {
  if (!sameOrigin(request)) return orderResponse({ error: 'Invalid request origin' }, 403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return orderResponse({ error: 'Submit your order as JSON' }, 415)
  }
  if (!(await viewer())) return orderResponse({ error: 'Sign in first' }, 401)
  const body: unknown = await request.json().catch(() => null)
  const reference = body && typeof body === 'object' && 'orderNumber' in body && Object.keys(body).length === 1
    ? orderReference(body.orderNumber) : ''
  if (!reference) return orderResponse({ error: 'Invalid order number' }, 400)
  return paymentResponse(reference)
}
