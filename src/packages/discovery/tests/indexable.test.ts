import { beforeEach, expect, it, vi } from 'vitest'
import { indexableResources } from '@/packages/discovery/indexable'
import { listBases } from '@/packages/reading/catalog'

const find = vi.hoisted(() => vi.fn())
vi.mock('@/packages/storage/server', () => ({ cms: async () => ({ find }) }))
vi.mock('@/packages/identity/session', () => ({ viewer: vi.fn() }))
vi.mock('@/packages/guest-orders/proof', () => ({ guestGrant: vi.fn() }))

beforeEach(() => { find.mockReset().mockResolvedValue({ docs: [] }) })

it('uses fresh catalog filters and ordering but only selects sitemap fields', async () => {
  expect(await indexableResources()).toEqual([])
  await listBases()
  expect(find).toHaveBeenCalledTimes(2)
  const [[sitemap], [catalog]] = find.mock.calls
  expect(catalog.select).toEqual({ draft: false })
  expect(sitemap).toEqual({ ...catalog, select: { creator: true, updatedAt: true } })
  expect(sitemap.where).not.toBe(catalog.where)
  expect(sitemap.sort).not.toBe(catalog.sort)
  expect(sitemap).toMatchObject({
    collection: 'knowledge-bases', depth: 0, pagination: false, sort: ['-updatedAt', '-id'],
  })
  expect(sitemap.where).toEqual({
    effectiveVersion: { exists: true }, restricted: { equals: false },
    saleStatus: { equals: 'active' }, saleBlocked: { equals: false },
    'creator.disabled': { equals: false }, 'creator.role': { equals: 'creator' },
  })
})

it.each([100, 101, 200, 201])('keeps all %i bases in order within D1’s parameter limit', async count => {
  const bases = Array.from({ length: count }, (_, index) => ({ id: count - index, creator: 7 }))
  find.mockImplementation(({ page, limit, where }) => {
    expect(where.creator).toEqual({ equals: 7 })
    expect(limit).toBe(100)
    expect(page).toBeLessThanOrEqual(Math.floor(count / limit) + 1)
    return { docs: bases.slice((page - 1) * limit, page * limit) }
  })
  expect(await listBases(7)).toEqual(bases)
  expect(find).toHaveBeenCalledTimes(Math.floor(count / 100) + 1)
})

it('fits the note query in 100 bindings and looks up a repeated creator in the next batch', async () => {
  const updatedAt = '2026-01-01T00:00:00.000Z'
  const bases = Array.from({ length: 49 }, (_, i) => ({
    id: 49 - i, creator: i === 48 ? { id: 7 } : 7, updatedAt,
  }))
  const noteTime = '2026-02-01T00:00:00.000Z'
  find.mockResolvedValueOnce({ docs: bases })
    .mockResolvedValueOnce({ docs: [{ username: 'first' }] })
    .mockResolvedValueOnce({ docs: [{ id: 81, updatedAt: noteTime }] })
    .mockResolvedValueOnce({ docs: [{ username: 'a/b c' }] })
    .mockResolvedValueOnce({ docs: [{ id: 82, updatedAt: noteTime }] })

  const profiles = bases.map(({ id }) => ({ path: `/kb-profile/${id}`, lastModified: updatedAt }))
  expect(await indexableResources()).toEqual([
    ...profiles.slice(0, 48), { path: '/kb-note/81', lastModified: noteTime },
    profiles[48], { path: '/kb-note/82', lastModified: noteTime },
    { path: '/creator-profile/first' }, { path: '/creator-profile/a%2Fb%20c' },
  ])
  expect(find).toHaveBeenCalledTimes(5)
  for (const [index, batch] of [bases.slice(0, 48), bases.slice(48)].entries()) {
    expect(find.mock.calls[1 + index * 2][0]).toMatchObject({
      collection: 'users', where: { id: { in: [7] }, role: { equals: 'creator' }, disabled: { equals: false } },
    })
    expect(find.mock.calls[2 + index * 2][0]).toMatchObject({
      collection: 'notes', where: {
        base: { in: batch.map(({ id }) => id) }, audience: { equals: 'public' },
        status: { equals: 'published' }, restricted: { equals: false },
      },
    })
  }
})
