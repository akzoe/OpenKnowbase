import { createHash, timingSafeEqual } from 'node:crypto'
import { reconcileDuePayments } from '@/packages/payments/process'

function digest(value: string) {
  return createHash('sha256').update(value).digest()
}

export async function POST(request: Request) {
  const secret = process.env.OKB_RECONCILE_SECRET?.trim()
  if (!secret || secret.length < 32) return new Response(null, { status: 503 })
  const authorization = request.headers.get('authorization')
  if (!authorization || !timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`))) {
    return new Response(null, { status: 401 })
  }
  try {
    return Response.json(await reconcileDuePayments(), { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    console.error('payment.reconciliation_unavailable')
    return new Response(null, { status: 503 })
  }
}
