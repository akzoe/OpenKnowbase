import { cms } from '@/packages/storage/server'
import { ownedBase } from './author'

export async function productWorkspace(id: number) {
  const base = await ownedBase(id)
  const payload = await cms()
  const where = { base: { equals: base.id } }
  const [versions, notes] = await Promise.all([
    payload.find({
      collection: 'product-versions', where, depth: 0, sort: '-id', limit: 5, pagination: false,
      select: { description: true, category: true, status: true, reason: true, createdAt: true, title: true, price30: true, price365: true },
    }),
    payload.find({
      collection: 'notes', where, depth: 0, sort: ['position', 'id'], pagination: false,
      select: { title: true, status: true, restricted: true, audience: true, position: true, updatedAt: true },
    }),
  ])
  return { base, versions: versions.docs, notes: notes.docs }
}
