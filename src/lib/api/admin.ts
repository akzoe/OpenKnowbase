import { Hono } from 'hono'
import { z } from 'zod'
import { adminRequest } from '@/lib/admin-api'
import { cms } from '@/lib/cms'
import { sandboxEnabled } from '@/lib/commerce'
import { reviewVersion } from '@/lib/creator'
import { adminStatement, recordSettlement, setTerms } from '@/lib/earnings'
import { govern, isGovernanceCommand } from '@/lib/governance'
import { reconciliationReport, reviewDifference, runReconciliation } from '@/lib/reconciliation'
import { adminSupport, replyToSupport } from '@/lib/support'
import { adminQueue, adminTransactions } from '@/lib/transaction-history'
import { reconcileOrder, reviewRefund } from '@/lib/transactions'
import { adapt, body, cursor, fail, form, found, id, ok, page, reason, reference, saved, session, type Env } from './http'

export const admin = new Hono<Env>()
admin.use('*', session('admin'))

for (const resource of ['users', 'kbs', 'orders', 'categories', 'reports'] as const) {
  admin.get('/' + resource, c => adapt(c, adminRequest(c.req.raw, resource)))
}
admin.on(['POST', 'PATCH', 'DELETE'], '/categories', c => adapt(c, adminRequest(c.req.raw, 'categories')))
admin.patch('/reports', c => adapt(c, adminRequest(c.req.raw, 'reports')))
admin.post('/governance', async c => {
  const input = await body(c, z.strictObject({ command: z.string(), id: z.int().positive(), reason }))
  if (!isGovernanceCommand(input.command)) return fail(c, 400, 'Invalid command.')
  return saved(c, await govern(c.get('actor').id, input.command, input.id, input.reason))
})

const search = z.string().trim().max(100).default('')
admin.get('/reviews', async c => {
  const input = z.strictObject({ page, q: search, status: z.enum(['pending', 'approved', 'rejected']).default('pending') })
    .parse(c.req.query())
  const result = await (await cms()).find({
    collection: 'product-versions', depth: 0, sort: '-id', page: input.page, limit: 20,
    where: { status: { equals: input.status }, ...(input.q && { title: { contains: input.q } }) },
    select: { base: true, status: true, title: true, description: true, category: true, price30: true,
      price365: true, reason: true, createdAt: true },
  })
  return ok(c, { items: result.docs, total: result.totalDocs, page: input.page })
})
admin.post('/reviews/:id', async c => {
  const input = await body(c, z.strictObject({
    decision: z.enum(['approved', 'rejected']), reason: z.string().trim().max(500).default(''),
  }))
  if (input.decision === 'rejected' && !input.reason) return fail(c, 400, 'Reason required.')
  await reviewVersion(id.parse(c.req.param('id')), input.decision, input.reason)
  return saved(c)
})
admin.get('/notes', async c => {
  const input = z.strictObject({ page, q: search, restricted: z.literal('1').optional() }).parse(c.req.query())
  const result = await (await cms()).find({
    collection: 'notes', depth: 0, sort: '-id', page: input.page, limit: 20,
    where: { ...(input.q && { title: { contains: input.q } }), ...(input.restricted && { restricted: { equals: true } }) },
    select: { base: true, title: true, summary: true, audience: true, status: true, restricted: true },
  })
  return ok(c, { items: result.docs, total: result.totalDocs, page: input.page })
})
admin.get('/audit', async c => {
  const input = z.strictObject({ page, q: search }).parse(c.req.query())
  const result = await (await cms()).find({
    collection: 'audit-events', depth: 0, sort: '-id', page: input.page, limit: 20,
    where: input.q ? { target: { contains: input.q } } : {},
    select: { actor: true, action: true, target: true, createdAt: true },
  })
  return ok(c, { items: result.docs, total: result.totalDocs, page: input.page })
})
admin.get('/orders/queue', async c => ok(c, await adminQueue()))
admin.get('/orders/:reference', async c => {
  const ref = reference.parse(c.req.param('reference'))
  const row = (await adminTransactions([ref])).get(ref)
  if (!row) return found(c, null)
  const { requestId, refundStatus, reason, reviewNote, startsAt, endsAt, revokedAt } = row
  return ok(c, { reference: ref, requestId, refundStatus, reason, reviewNote, startsAt, endsAt, revokedAt,
    events: row.events.map(({ action, at, actorId }) => ({ action, at, actorId })) })
})
admin.post('/orders/:reference/refund', async c => {
  const input = await body(c, z.strictObject({
    decision: z.enum(['approve', 'reject']), requestId: z.int().positive(), reason,
  }))
  await reviewRefund(reference.parse(c.req.param('reference')), input.decision, input.reason, input.requestId)
  return saved(c)
})
admin.post('/orders/:reference/reconcile', async c => {
  await reconcileOrder(reference.parse(c.req.param('reference')))
  return saved(c)
})
admin.post('/sandbox/refund', c => adapt(c, adminRequest(c.req.raw, 'refund')))

admin.get('/support', async c => {
  const input = z.strictObject({ page, q: search, view: z.string().max(20).default('') }).parse(c.req.query())
  return ok(c, await adminSupport(input))
})
admin.post('/support/:id/reply', async c => {
  const input = await body(c, z.strictObject({
    kind: z.enum(['order', 'note']), expected: z.enum(['PENDING', 'REVIEWED']),
    command: z.enum(['REVIEWED', 'RESOLVED', 'DISMISSED']), reason,
  }))
  const result = await replyToSupport(form({ ...input, id: z.uuid().parse(c.req.param('id')) }))
  if (result === 'invalid') return fail(c, 400, 'Invalid reply.')
  return saved(c, result === 'saved')
})

admin.get('/finance/:id', async c => found(c, await adminStatement(
  id.parse(c.req.param('id')), sandboxEnabled(), cursor.parse(c.req.query('before')),
)))
admin.post('/finance/:id/terms', async c => {
  const input = await body(c, z.strictObject({
    expected: z.int().nonnegative(), rate: z.string().max(10), reason: reason.max(300),
  }))
  return saved(c, await setTerms(id.parse(c.req.param('id')), input.expected, input.rate, input.reason))
})
admin.post('/finance/:id/settlements', async c => {
  const input = await body(c, z.strictObject({
    through: z.int().positive(), amount: z.int().positive(), receipt: z.string().regex(/^[A-Za-z0-9_-]{6,80}$/),
    confirmed: z.literal(true),
  }))
  return saved(c, await recordSettlement(id.parse(c.req.param('id')), input.through, input.amount, input.receipt))
})
admin.get('/reconciliation', async c => {
  const input = z.strictObject({ page, run: z.uuid().optional(), pending: z.literal('1').optional() }).parse(c.req.query())
  return found(c, await reconciliationReport(input.run ?? '', input.page, !!input.pending))
})
admin.post('/reconciliation', async c => {
  const { day } = await body(c, z.strictObject({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
  const result = await runReconciliation(day)
  if ('error' in result) return fail(c, result.error === 'invalid' ? 400 : 503, 'Reconciliation unavailable.')
  return ok(c, result, 201)
})
admin.post('/reconciliation/:run/review', async c => {
  const input = await body(c, z.strictObject({ item: z.int().positive(), note: reason }))
  return saved(c, await reviewDifference(z.uuid().parse(c.req.param('run')), input.item, input.note))
})
