import { listedBaseQuery } from '@/packages/reading/catalog'
import { cms } from '@/packages/storage/server'

export async function indexableResources() {
  const pages: { path: string; lastModified?: string }[] = []
  const payload = await cms()
  const { docs: bases } = await payload.find({
    ...listedBaseQuery(),
    select: { creator: true, updatedAt: true },
  })
  const creators = new Set<string>()

  // Keep each IN query below D1's bound parameter limit.
  for (let offset = 0; offset < bases.length; offset += 75) {
    const batch = bases.slice(offset, offset + 75)
    const creatorIds = batch.map(({ creator }) =>
      typeof creator === 'number' ? creator : creator.id,
    )
    const [authors, notes] = await Promise.all([
      payload.find({
        collection: 'users',
        depth: 0,
        pagination: false,
        select: { username: true },
        where: {
          id: { in: [...new Set(creatorIds)] },
          role: { equals: 'creator' },
          disabled: { equals: false },
        },
      }),
      payload.find({
        collection: 'notes',
        depth: 0,
        pagination: false,
        select: { updatedAt: true },
        where: {
          base: { in: batch.map(({ id }) => id) },
          audience: { equals: 'public' },
          status: { equals: 'published' },
          restricted: { equals: false },
        },
      }),
    ])

    for (const { username } of authors.docs) {
      if (username) creators.add(username)
    }
    for (const { id, updatedAt } of batch) {
      pages.push({ path: `/kb-profile/${id}`, lastModified: updatedAt })
    }
    for (const { id, updatedAt } of notes.docs) {
      pages.push({ path: `/kb-note/${id}`, lastModified: updatedAt })
    }
  }
  for (const username of creators) {
    pages.push({ path: `/creator-profile/${encodeURIComponent(username)}` })
  }
  return pages
}
