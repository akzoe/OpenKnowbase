import { expect, it, vi } from 'vitest'
import { saveProduct } from '@/packages/publishing/author'

const find = vi.fn()
vi.mock('@/packages/identity/session', () => ({ requireRole: async () => ({ id: 1 }) }))
vi.mock('@/packages/storage/server', () => ({ cms: async () => ({ find }) }))

it.each([false, true])('checks the latest version without a total before saving (submit=%s)', async submit => {
  const updatedAt = '2026-01-01T00:00:00.000Z'
  const draft = { title: 'Guide', description: 'Intro', category: 'Books', price30: 100, price365: 0 }
  find.mockReset()
    .mockResolvedValueOnce({ docs: [{ id: 7, updatedAt }] })
    .mockResolvedValueOnce({ docs: [{ status: 'pending' }] })

  await expect(saveProduct(7, draft, submit, updatedAt)).rejects.toThrow('A version is already under review.')
  expect(find).toHaveBeenCalledWith({
    collection: 'product-versions', where: { base: { equals: 7 } }, sort: '-id', depth: 0, limit: 1, pagination: false,
  })
})
