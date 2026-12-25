import { Hono } from 'hono'
import { coverPath, loadError } from '@/packages/discovery/search'
import { publicCreator } from '@/packages/discovery/creator'
import { discoveryData } from '@/packages/discovery/results'
import { POST as recordEvent } from '@/packages/discovery/events'
import { GET as ready } from '@/packages/health/http'
import { legalSections } from '@/packages/legal/documents'
import { legalVersion } from '@/packages/legal/version'
import { paymentProvider } from '@/packages/payments/status'
import { knowledgeBaseDetail } from '@/packages/reading/detail'
import { checkoutOffer } from '@/packages/payments/orders'
import { readNote } from '@/packages/reading/note'
import { adapt, fail, found, id, ok, type Env } from '@/packages/http/lib/http'

export const catalog = new Hono<Env>()

catalog.get('/health/live', c => ok(c, { status: 'alive' }))
catalog.get('/health/ready', c => ready(c.req.raw))
catalog.get('/legal', c => ok(c, {
  legalVersion, sections: legalSections.map(({ id, label, summary }) => ({ id, label, summary })),
}))
catalog.get('/legal/:section', c => {
  const section = legalSections.find(item => item.id === c.req.param('section'))
  return found(c, section && { legalVersion, ...section })
})
catalog.get('/discovery', async c => {
  try {
    return ok(c, await discoveryData(c.req.raw))
  } catch {
    return fail(c, 500, loadError)
  }
})
catalog.post('/discovery/events', c => adapt(c, recordEvent(c.req.raw)))
catalog.get('/creators/:username', async c => {
  const result = await publicCreator(c.req.param('username'))
  return result.status === 200 ? ok(c, result.data) : fail(c, result.status, result.error)
})
catalog.get('/knowledge-bases/:id', async c => {
  const detail = await knowledgeBaseDetail(id.parse(c.req.param('id')))
  if (!detail) return found(c, null)
  const { base, author: creator, notes, terms, hasAccess } = detail
  return ok(c, {
    id: base.id, title: base.title, description: base.description, category: base.category, cover: coverPath(base.cover),
    creator, notes, terms, hasAccess,
  })
})
catalog.get('/knowledge-bases/:id/offer', async c => {
  const offer = await checkoutOffer(id.parse(c.req.param('id')))
  return found(c, offer && { ...offer, provider: paymentProvider(), legalVersion })
})
catalog.get('/notes/:id', async c => found(c, await readNote(id.parse(c.req.param('id')))))
