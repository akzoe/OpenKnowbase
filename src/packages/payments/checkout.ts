import { reportTransactionFailure } from '@/packages/telemetry/events'
import { createHmac } from 'node:crypto'
import { orderResponse } from '@/packages/http/responses'
import { viewer } from '@/packages/identity/session'
import { checkoutOffer, createOrder, OrderError } from '@/packages/payments/orders'
import { sameOrigin } from '@/packages/http/origin'
import { paymentProvider } from '@/packages/payments/status'
import { paymentResponse } from '@/packages/payments/lib/payment'

const fields = new Set(['knowledgeBaseId', 'versionId', 'termDays', 'acceptedTerms', 'provider'])

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function positiveId(value: unknown) {
  const id = typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value) ? Number(value) : value
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null
}

function failure(status: number, error: string) {
  return orderResponse({ ok: false, error }, status)
}

function newReference(buyerId: number, key: string | null) {
  if (!key) return crypto.randomUUID().replaceAll('-', '')
  const secret = process.env.PAYLOAD_SECRET
  if (!secret) throw new Error('Missing checkout key')
  return createHmac('sha256', secret).update(`openknowbase:checkout:v1:${buyerId}:${key}`)
    .digest('hex').slice(0, 32)
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failure(403, 'Invalid request origin')
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return failure(415, 'Submit your order as JSON')
  }
  const provider = paymentProvider()
  if (!provider) return failure(503, 'Payments are unavailable')
  const buyer = await viewer()
  if (!buyer) return failure(401, 'Sign in first')

  const key = request.headers.get('idempotency-key')
  const body: unknown = await request.json().catch(() => null)
  if (!isJsonObject(body) ||
      Object.keys(body).some((field) => !fields.has(field)) ||
      (key !== null && !/^[\w.:-]{1,128}$/.test(key)) ||
      (body.provider !== undefined && body.provider !== provider) ||
      body.acceptedTerms !== true || (body.termDays !== 30 && body.termDays !== 365)) {
    return failure(400, 'Confirm the duration and accept the agreements')
  }
  const baseId = positiveId(body.knowledgeBaseId)
  const versionId = positiveId(body.versionId)
  if (!baseId || !versionId) return failure(400, 'Invalid knowledge base ID or version')

  let reference: string | undefined
  try {
    const offer = await checkoutOffer(baseId)
    if (!offer || offer.versionId !== versionId) return failure(409, 'Confirm your subscription option again')
    reference = newReference(buyer.id, key)
    const orderNumber = await createOrder({
      reference,
      buyerId: buyer.id,
      baseId,
      versionId,
      termDays: body.termDays,
      consent: true,
    })
    return paymentResponse(orderNumber, 201)
  } catch (error) {
    reportTransactionFailure('create', reference)
    return error instanceof OrderError ? failure(409, 'Confirm your order again') : failure(500, 'Couldn’t submit your order. Try again later.')
  }
}
