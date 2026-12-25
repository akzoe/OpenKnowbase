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

it('keeps 75-base batches in order and looks up a repeated creator again in the next batch', async () => {
  const updatedAt = '2026-01-01T00:00:00.000Z'
  const bases = Array.from({ length: 76 }, (_, i) => ({
    id: 76 - i, creator: i === 75 ? { id: 7 } : 7, updatedAt,
  }))
  const noteTime = '2026-02-01T00:00:00.000Z'
  find.mockResolvedValueOnce({ docs: bases })
    .mockResolvedValueOnce({ docs: [{ username: 'first' }] })
    .mockResolvedValueOnce({ docs: [{ id: 81, updatedAt: noteTime }] })
    .mockResolvedValueOnce({ docs: [{ username: 'a/b c' }] })
    .mockResolvedValueOnce({ docs: [{ id: 82, updatedAt: noteTime }] })

  const profiles = bases.map(({ id }) => ({ path: `/kb-profile/${id}`, lastModified: updatedAt }))
  expect(await indexableResources()).toEqual([
    ...profiles.slice(0, 75), { path: '/kb-note/81', lastModified: noteTime },
    profiles[75], { path: '/kb-note/82', lastModified: noteTime },
    { path: '/creator-profile/first' }, { path: '/creator-profile/a%2Fb%20c' },
  ])
  expect(find).toHaveBeenCalledTimes(5)
  for (const [index, batch] of [bases.slice(0, 75), bases.slice(75)].entries()) {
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
