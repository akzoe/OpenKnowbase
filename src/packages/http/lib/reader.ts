import { Hono } from 'hono'
import { z } from 'zod'
import * as avatar from '@/packages/avatars/http'
import * as profile from '@/packages/identity/profile'
import { POST as checkout } from '@/packages/payments/checkout'
import { POST as pay } from '@/packages/payments/intent'
import { GET as status } from '@/packages/payments/check'
import { POST as cancel } from '@/packages/payments/cancel'
import { recordOpening } from '@/packages/reading/progress'
import { readerLibrary } from '@/packages/reading/library'
import { readerHistory } from '@/packages/payments/reader'
import { viewer } from '@/packages/identity/session'
import { buyerReceipt, confirmSandboxOrder, sandboxEnabled } from '@/packages/payments/orders'
import { emailResult, unavailable } from '@/packages/verification/email'
import { normalizePhone } from '@/packages/identity/addresses'
import { authResponse } from '@/packages/identity/http'
import { guestReceipts } from '@/packages/guest-orders/lookup'
import { parseSupportTarget, readerSupport, submitSupport } from '@/packages/operations/support'
import { requestRefund } from '@/packages/payments/process'
import { adapt, body, fail, form, found, id, ok, page, reason, reference, saved, session, type Env } from '@/packages/http/lib/http'

export const reader = new Hono<Env>()

reader.post('/auth/login', c => adapt(c, authResponse(c.req.raw, 'login')))
reader.post('/auth/logout', c => adapt(c, authResponse(c.req.raw, 'logout')))

const emailFields = {
  email: z.string().max(320), consent: z.literal(true), legalVersion: z.string().max(100).optional(),
  returnTo: z.string().max(2048).optional(),
}
const emailBody = z.discriminatedUnion('step', [
  z.strictObject({ ...emailFields, step: z.literal('request') }),
  z.strictObject({
    ...emailFields, step: z.literal('verify'), challenge: z.uuid(), code: z.string().regex(/^\d{6}$/),
    password: z.string().min(8).max(128).optional(),
  }),
])
reader.post('/auth/email/:purpose', async c => {
  const purpose = z.enum(['register', 'recover', 'bind']).parse(c.req.param('purpose'))
  const actor = await viewer()
  if (purpose === 'bind' && !actor) return fail(c, 401, 'Sign in first.')
  if (purpose !== 'bind' && actor) return fail(c, 409, 'Already signed in.')
  const input = await body(c, emailBody)
  const requiresPassword = purpose !== 'bind'
  if (input.step === 'verify' && requiresPassword !== Boolean(input.password)) {
    return fail(c, 400, 'Check the password field for this action.')
  }
  const result = await emailResult(purpose, input)
  if ('redirectTo' in result) return ok(c, result)
  if (result.error) return fail(c, result.error === unavailable ? 503 : 400, result.error)
  return ok(c, result)
})

reader.get('/account/me', c => profile.GET(c.req.raw))
reader.get('/account/profile', c => profile.GET(c.req.raw))
reader.patch('/account/profile', c => profile.PATCH(c.req.raw))
reader.delete('/account/profile', c => profile.DELETE(c.req.raw))
reader.get('/account/avatar', c => avatar.GET(c.req.raw))
reader.post('/account/avatar', c => avatar.POST(c.req.raw))
reader.delete('/account/avatar', c => avatar.DELETE(c.req.raw))
reader.get('/account/library', session(), async c => ok(c, await readerLibrary(c.get('actor').id)))
reader.post('/notes/:id/open', session(), async c => {
  const recorded = await recordOpening(id.parse(c.req.param('id')))
  return recorded ? saved(c) : fail(c, 403, 'Reading progress unavailable.')
})

reader.get('/orders', session(), async c => {
  const filters = z.strictObject({ page, status: z.enum(['pending', 'paid', 'cancelled', 'refunded']).optional() })
    .parse(c.req.query())
  const { orders, pagination } = await readerHistory(c.get('actor').id, filters.page, filters.status)
  return ok(c, { orders, pagination })
})
reader.post('/orders/lookup', async c => {
  const input = await body(c, z.strictObject({ phone: z.string().max(32), consent: z.literal(true) }))
  const phone = normalizePhone(input.phone)
  if (!phone) return fail(c, 400, 'Invalid phone number.')
  if (await viewer()) return fail(c, 409, 'Use your account orders.')
  return ok(c, { orders: await guestReceipts(phone) })
})
reader.post('/orders/checkout', session(), c => adapt(c, checkout(c.req.raw)))
reader.post('/orders/pay', session(), c => adapt(c, pay(c.req.raw)))
reader.post('/orders/cancel', c => adapt(c, cancel(c.req.raw)))
reader.get('/orders/status', c => adapt(c, status(c.req.raw)))
reader.get('/orders/:reference', async c => found(c, await buyerReceipt(reference.parse(c.req.param('reference')))))
reader.post('/orders/:reference/sandbox-confirm', session(), async c => {
  if (!sandboxEnabled()) return fail(c, 404, 'Sandbox unavailable.')
  await confirmSandboxOrder(reference.parse(c.req.param('reference')))
  return saved(c)
})
reader.post('/orders/:reference/refund', session(), async c => {
  const input = await body(c, z.strictObject({ reason }))
  await requestRefund(reference.parse(c.req.param('reference')), input.reason)
  return ok(c, { status: 'requested' }, 201)
})

reader.get('/support', session(), async c => {
  const { order, note, page: current } = z.strictObject({ order: reference.optional(), note: z.string().optional(), page })
    .parse(c.req.query())
  const target = parseSupportTarget({ order, note })
  if (!target && (order !== undefined || note !== undefined)) return fail(c, 400, 'Invalid support target.')
  return ok(c, await readerSupport(target, current))
})
reader.post('/support', session(), async c => {
  const input = await body(c, z.strictObject({
    order: reference.optional(), note: z.int().positive().optional(), reason: z.string().max(40), description: reason,
  }))
  const result = await submitSupport(form(input))
  if (result === 'invalid') return fail(c, 400, 'Invalid support request.')
  if (result === 'unavailable') return fail(c, 404, 'Target unavailable.')
  if (result === 'unchanged') return fail(c, 409, 'Request already submitted.')
  return ok(c, { status: result }, 201)
})
