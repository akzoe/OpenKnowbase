import { Hono } from 'hono'
import { coverPath, creatorId, termsFor } from '@/app/(frontend)/_discovery/catalog'
import { GET as publicCreator } from '@/app/(frontend)/api/creator-public/[username]/route'
import { GET as discover } from '@/app/(frontend)/api/discovery/route'
import { POST as recordEvent } from '@/app/(frontend)/api/discovery/events/route'
import { GET as ready } from '@/app/(frontend)/api/v1/health/route'
import { legalSections } from '@/app/(frontend)/legal/sections'
import { legalVersion } from '@/app/(frontend)/legal/version'
import { paymentProvider } from '@/app/(frontend)/payment/receipt'
import { viewer } from '@/lib/auth'
import { activeGrant, getBase, getCreator, listNotes } from '@/lib/catalog'
import { checkoutOffer } from '@/lib/commerce'
import { guestGrant } from '@/lib/order-proof'
import { readNote } from '@/lib/reading'
import { adapt, found, id, ok, type Env } from './http'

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
catalog.get('/discovery', c => adapt(c, discover(c.req.raw)))
catalog.post('/discovery/events', c => adapt(c, recordEvent(c.req.raw)))
catalog.get('/creators/:username', c => adapt(c, publicCreator(c.req.raw, {
  params: Promise.resolve({ username: c.req.param('username') }),
})))
catalog.get('/knowledge-bases/:id', async c => {
  const base = await getBase(id.parse(c.req.param('id')))
  if (!base) return found(c, null)
  const user = await viewer()
  const [creator, notes, grant] = await Promise.all([
    getCreator(creatorId(base)), listNotes(base.id), user ? activeGrant(user.id, base.id) : guestGrant(base.id),
  ])
  return ok(c, {
    id: base.id, title: base.title, description: base.description, category: base.category, cover: coverPath(base.cover),
    creator, notes, terms: termsFor(base), hasAccess: !!grant || (user?.role === 'creator' && user.id === creatorId(base)),
  })
})
catalog.get('/knowledge-bases/:id/offer', async c => {
  const offer = await checkoutOffer(id.parse(c.req.param('id')))
  return found(c, offer && { ...offer, provider: paymentProvider(), legalVersion })
})
catalog.get('/notes/:id', async c => found(c, await readNote(id.parse(c.req.param('id')))))
