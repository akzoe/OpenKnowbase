import { createHmac } from 'node:crypto'
import { orderResponse } from '@/lib/account-api'
import { viewer } from '@/lib/auth'
import { checkoutOffer, createOrder, OrderError, sandboxEnabled } from '@/lib/commerce'
import { sameOrigin } from '@/lib/site-origin'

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
  if (!sameOrigin(request)) return failure(403, '请求来源无效')
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return failure(415, '请使用 JSON 提交订单')
  }
  if (!sandboxEnabled()) return failure(503, '模拟支付未开放')
  const buyer = await viewer()
  if (!buyer) return failure(401, '请先登录')

  const key = request.headers.get('idempotency-key')
  const body: unknown = await request.json().catch(() => null)
  if (!isJsonObject(body) ||
      Object.keys(body).some((field) => !fields.has(field)) ||
      (key !== null && !/^[\w.:-]{1,128}$/.test(key)) ||
      (body.provider !== undefined && body.provider !== 'sandbox') ||
      body.acceptedTerms !== true || (body.termDays !== 30 && body.termDays !== 365)) {
    return failure(400, '请确认期限并同意相关协议')
  }
  const baseId = positiveId(body.knowledgeBaseId)
  const versionId = positiveId(body.versionId)
  if (!baseId || !versionId) return failure(400, '知识库编号或版本无效')

  try {
    const offer = await checkoutOffer(baseId)
    if (!offer || offer.versionId !== versionId) return failure(409, '请重新确认订阅选项')
    const orderNumber = await createOrder({
      reference: newReference(buyer.id, key),
      buyerId: buyer.id,
      baseId,
      versionId,
      termDays: body.termDays,
      consent: true,
    })
    return orderResponse({
      ok: true,
      checkout: { orderNumber, provider: 'sandbox' },
      paymentUrl: `/payment/qr?order=${orderNumber}`,
    }, 201)
  } catch (error) {
    return error instanceof OrderError ? failure(409, '请重新确认订单') : failure(500, '暂时无法提交订单')
  }
}
