import type { MetadataRoute } from 'next'
import { siteOrigin } from '@/packages/http/origin'

export const dynamic = 'force-dynamic'

export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin()
  return {
    rules: {
      userAgent: '*',
      allow: [
        '/$',
        '/legal/',
        '/creator-profile/',
        '/kb-profile/',
        '/kb-note/',
        '/covers/',
        '/_next/',
        '/sitemap.xml',
      ],
      disallow: '/',
    },
    ...(origin && { sitemap: `${origin}/sitemap.xml` }),
  }
}
