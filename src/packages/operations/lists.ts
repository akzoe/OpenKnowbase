import type { Where } from 'payload'
import { cms } from '@/packages/storage/server'

type Filter = { view: string; q: string; page: number }

function pagination({ page }: Filter) {
  return { depth: 0, page, limit: 12, sort: '-id' }
}

export async function listUsers(list: Filter) {
  const payload = await cms()
  const options = pagination(list)
  const where: Where = {}
  if (list.view === 'requested') where.creatorRequested = { equals: true }
  if (list.view === 'disabled') where.disabled = { equals: true }
  if (list.view === 'creator') where.role = { equals: 'creator' }
  if (list.q) where.or = [
    { displayName: { contains: list.q } }, { username: { contains: list.q } },
    ...(/^[1-9]\d{0,14}$/.test(list.q) ? [{ id: { equals: Number(list.q) } }] : []),
  ]
  return payload.find({
    collection: 'users', ...options, where, sort: ['-creatorRequested', '-id'],
    select: { displayName: true, username: true, phone: true, email: true, role: true, creatorRequested: true, disabled: true, bio: true, createdAt: true },
  })
}

export async function listOrders(list: Filter) {
  const payload = await cms()
  const options = pagination(list)
  const where: Where = {}
  if (list.view !== 'all') where.status = { equals: list.view }
  if (list.q) where.or = [{ reference: { contains: list.q } }, { title: { contains: list.q } }]
  return payload.find({ collection: 'orders', ...options, where })
}

export async function listAudit(list: Filter) {
  const payload = await cms()
  const options = pagination(list)
  const where: Where = {}
  if (list.q) where.target = { contains: list.q }
  return payload.find({ collection: 'audit-events', ...options, where })
}

export async function listReviews(list: Filter) {
  const payload = await cms()
  const options = pagination(list)
  const where: Where = {}
  where.status = { equals: list.view }
  if (list.q) where.title = { contains: list.q }
  return payload.find({ collection: 'product-versions', ...options, where })
}

export async function listNotes(list: Filter) {
  const payload = await cms()
  const options = pagination(list)
  const where: Where = {}
  if (list.q) where.title = { contains: list.q }
  if (list.view === 'limited') where.restricted = { equals: true }
  where['base.archivedAt'] = { exists: false }
  return payload.find({
    collection: 'notes', ...options, where,
    select: { base: true, title: true, summary: true, body: true, audience: true, status: true, restricted: true },
  })
}

export async function listBases(list: Filter) {
  const payload = await cms()
  const options = pagination(list)
  const where: Where = {}
  if (list.q) where.title = { contains: list.q }
  if (list.view === 'blocked') where.saleBlocked = { equals: true }
  if (list.view === 'restricted' || list.view === 'limited') where.restricted = { equals: true }

  where.archivedAt = { exists: list.view === 'archived' }
  return payload.find({
    collection: 'knowledge-bases', ...options, where,
    select: { creator: true, title: true, category: true, archivedAt: true, saleBlocked: true, saleStatus: true, restricted: true },
  })
}

export async function reviewPage(input: { page: number; q: string; status: 'pending' | 'approved' | 'rejected' }) {
  const result = await (await cms()).find({
    collection: 'product-versions', depth: 0, sort: '-id', page: input.page, limit: 20,
    where: { status: { equals: input.status }, ...(input.q && { title: { contains: input.q } }) },
    select: { base: true, status: true, title: true, description: true, category: true, price30: true,
      price365: true, reason: true, createdAt: true },
  })
  return { items: result.docs, total: result.totalDocs, page: input.page }
}

export async function notePage(input: { page: number; q: string; restricted?: '1' }) {
  const result = await (await cms()).find({
    collection: 'notes', depth: 0, sort: '-id', page: input.page, limit: 20,
    where: { ...(input.q && { title: { contains: input.q } }), ...(input.restricted && { restricted: { equals: true } }) },
    select: { base: true, title: true, summary: true, audience: true, status: true, restricted: true },
  })
  return { items: result.docs, total: result.totalDocs, page: input.page }
}

export async function auditPage(input: { page: number; q: string }) {
  const result = await (await cms()).find({
    collection: 'audit-events', depth: 0, sort: '-id', page: input.page, limit: 20,
    where: input.q ? { target: { contains: input.q } } : {},
    select: { actor: true, action: true, target: true, createdAt: true },
  })
  return { items: result.docs, total: result.totalDocs, page: input.page }
}
