import type { MetadataRoute } from 'next'
import { indexableResources } from '@/packages/discovery/indexable'
import { siteOrigin } from '@/packages/http/origin'
import { legalSections } from '@/packages/legal/documents'

// Recheck visibility on each request, including after a withdrawal or restriction.
export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin()
  if (!origin) return []

  const pages: MetadataRoute.Sitemap = [
    '/',
    ...legalSections.map(({ id }) => `/legal/${id}`),
  ].map((path) => ({ url: `${origin}${path}` }))

  for (const {path, ...metadata} of await indexableResources()) pages.push({url: origin + path, ...metadata})
  return pages
}
