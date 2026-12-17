import { viewer } from '@/packages/identity/session'
import { createApiSubsiteService } from './create'
import { pageView, slug } from './lib/schemas'
import { reply, body, missing } from './lib/responses'

export async function publicRoute(request: Request, parts: string[]) {
  const name = slug.parse(parts[0])
  if (parts.length === 1 && (request.method === 'GET' || request.method === 'HEAD')) {
    const service = await createApiSubsiteService()
    return reply(request, await service.readPublic(name))
  }
  if (parts.length === 2 && parts[1] === 'views' && request.method === 'POST') {
    const { path, pageId } = pageView.parse(await body(request))
    const user = await viewer()
    const service = await createApiSubsiteService()
    return reply(request, await service.recordPageView({
      slug: name, path, pageId, viewerId: user ? String(user.id) : null,
    }), 202)
  }
  return missing(request)
}
