import { orderResponse } from '@/lib/account-api'
import { viewer } from '@/lib/auth'
import { sameOrigin } from '@/lib/site-origin'
import { orderReference } from '../../../../payment/receipt'
import { paymentResponse } from '../payment'

export { retiredFeature as GET } from '@/lib/retired-api'

export async function POST(request: Request) {
  if (!sameOrigin(request)) return orderResponse({ error: '请求来源无效' }, 403)
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return orderResponse({ error: '请使用 JSON 提交订单' }, 415)
  }
  if (!(await viewer())) return orderResponse({ error: '请先登录' }, 401)
  const body: unknown = await request.json().catch(() => null)
  const reference = body && typeof body === 'object' && 'orderNumber' in body && Object.keys(body).length === 1
    ? orderReference(body.orderNumber) : ''
  if (!reference) return orderResponse({ error: '订单号无效' }, 400)
  return paymentResponse(reference)
}
