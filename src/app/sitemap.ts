import type { MetadataRoute } from 'next'
import { listBases } from '@/lib/catalog'
import { cms } from '@/lib/cms'
import { siteOrigin } from '@/lib/site-origin'
import { legalSections } from './(frontend)/legal/sections'

// Recheck visibility on each request, including after a withdrawal or restriction.
export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin()
  if (!origin) return []

  const pages: MetadataRoute.Sitemap = [
    '/',
    ...legalSections.map(({ id }) => `/legal/${id}`),
  ].map((path) => ({ url: `${origin}${path}` }))

  const bases = await listBases()
  const payload = await cms()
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
      pages.push({ url: `${origin}/kb-profile/${id}`, lastModified: updatedAt })
    }
    for (const { id, updatedAt } of notes.docs) {
      pages.push({ url: `${origin}/kb-note/${id}`, lastModified: updatedAt })
    }
  }
  for (const username of creators) {
    pages.push({ url: `${origin}/creator-profile/${encodeURIComponent(username)}` })
  }
  return pages
}
