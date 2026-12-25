import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listBases, listNotes } from '@/packages/operations/lists'

const find = vi.hoisted(() => vi.fn())
vi.mock('@/packages/storage/server', () => ({ cms: async () => ({ find }) }))

const pagination = { depth: 0, page: 2, limit: 12, sort: '-id' }
const results = { docs: [{ id: 8 }, { id: 4 }], totalDocs: 14, totalPages: 2 }

beforeEach(() => {
  find.mockReset().mockResolvedValue(results)
})

describe('/admin/kbs lists', () => {
  it.each([
    { view: 'notes', q: '', filters: {} },
    { view: 'limited', q: '春', filters: { title: { contains: '春' }, restricted: { equals: true } } },
  ])('keeps the body for disclosure but omits drafts in $view', async ({ view, q, filters }) => {
    expect(await listNotes({ view, q, page: 2 })).toEqual(results)
    expect(find).toHaveBeenCalledExactlyOnceWith({
      collection: 'notes', ...pagination,
      where: { 'base.archivedAt': { exists: false }, ...filters },
      select: { base: true, title: true, summary: true, body: true, audience: true, status: true, restricted: true },
    })
  })

  it.each([
    { view: 'all', q: '', filters: {} },
    { view: 'blocked', q: '春', filters: { title: { contains: '春' }, saleBlocked: { equals: true } } },
    { view: 'restricted', q: '', filters: { restricted: { equals: true } } },
    { view: 'archived', q: '', filters: {} },
  ])('requests only the base fields used in $view', async ({ view, q, filters }) => {
    expect(await listBases({ view, q, page: 2 })).toEqual(results)
    expect(find).toHaveBeenCalledExactlyOnceWith({
      collection: 'knowledge-bases', ...pagination,
      where: { archivedAt: { exists: view === 'archived' }, ...filters },
      select: { creator: true, title: true, category: true, archivedAt: true, saleBlocked: true, saleStatus: true, restricted: true },
    })
  })
})
