import { z } from 'zod'
import { v1Response } from '@/lib/account-api'
import { viewer } from '@/lib/auth'
import { sameOrigin } from '@/lib/site-origin'
import { createApiSubsiteService } from '@/lib/subsites/api-service'
import type { Actor, ServiceFailureCode, ServiceResult, SubsiteService } from '@/lib/subsites/service'
import { commands, create, identity, pageView, pagination, platformId, slug, uuid } from './schemas'

const statuses: Record<ServiceFailureCode, number> = {
  VALIDATION_FAILED: 400, UNAUTHORIZED: 401, FORBIDDEN: 403,
  NOT_FOUND: 404, CONFLICT: 409, INTERNAL_ERROR: 500,
}

function failure(request: Request, code: ServiceFailureCode, message: string, details?: unknown) {
  return v1Response(request, null, statuses[code], { code, message, details })
}

function reply(request: Request, outcome: ServiceResult<unknown>, status = 200) {
  if (outcome.ok === false) return failure(request, outcome.code, outcome.message, outcome.details)
  return outcome.replayed
    ? v1Response(request, outcome.data, 200, null, { replayed: true })
    : v1Response(request, outcome.data, status)
}

function missing(request: Request) {
  return failure(request, 'NOT_FOUND', 'Subsite or resource not found')
}

async function read(request: Request, service: SubsiteService, actor: Actor, parts: string[]) {
  const [site, resource = '', id] = parts
  if (parts.length === 1) {
    const context = await service.loadContext(actor, site)
    if (context.ok === false) return reply(request, context)
    const { subsite, role, isAdmin } = context.data
    if (!isAdmin && role === null) return missing(request)
    return v1Response(request, { subsite, memberRole: role })
  }
  if (parts.length === 3) {
    switch (resource) {
      case 'pages': return reply(request, await service.getPage(actor, site, uuid.parse(id)))
      case 'navigation': return reply(request, await service.getNavigationItem(actor, site, uuid.parse(id)))
      case 'placements': return reply(request, await service.getPlacement(actor, site, uuid.parse(id)))
      case 'versions': return reply(request, await service.getVersion(actor, site, Number(platformId.parse(id))))
      case 'orders': return reply(request, await service.getAttributedOrder(actor, site, z.string().regex(/^[\w.-]{1,128}$/).parse(id)))
      default: return missing(request)
    }
  }
  if (resource === 'analytics') return reply(request, await service.analytics(actor, site))
  if (resource === 'validation') return reply(request, await service.validateDraft(actor, site))

  const paging = pagination.parse(Object.fromEntries(new URL(request.url).searchParams))
  let outcome: ServiceResult<{ rows: unknown[]; total: number }>
  switch (resource) {
    case '': outcome = await service.listSubsites(actor, paging); break
    case 'pages': outcome = await service.listPages(actor, site, paging); break
    case 'members': outcome = await service.listMembers(actor, site, paging); break
    case 'navigation': outcome = await service.listNavigation(actor, site, paging); break
    case 'placements': outcome = await service.listPlacements(actor, site, paging); break
    case 'versions': outcome = await service.listVersions(actor, site, paging); break
    case 'orders': outcome = await service.listAttributedOrders(actor, site, paging); break
    case 'audit': outcome = await service.listAudit(actor, site, paging); break
    default: return missing(request)
  }
  if (outcome.ok === false) return reply(request, outcome)
  return v1Response(request, outcome.data.rows, 200, null, { ...paging, total: outcome.data.total })
}

async function body(request: Request): Promise<unknown> {
  const text = await request.text()
  if (!text && request.method === 'DELETE') return {}
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new SyntaxError('Expected JSON')
  }
  return JSON.parse(text)
}

async function write(request: Request, service: SubsiteService, actor: Actor, parts: string[]) {
  const [subsiteId, resource, id] = parts
  if (!parts.length && request.method === 'POST') {
    return reply(request, await service.createSubsite(actor, create.parse(await body(request))), 201)
  }
  if (parts.length === 2 && resource === 'slug' && request.method === 'PATCH') {
    return reply(request, await service.updateIdentity(actor, subsiteId, identity.parse(await body(request))))
  }
  if (!resource || !/^[a-z-]+$/.test(resource)) return missing(request)
  const suffix = id === undefined ? '' : id === 'home' || id === 'reorder' ? `/${id}` : '/:id'
  const endpoint = commands.get(`${request.method} ${resource}${suffix}`)
  if (!endpoint) return missing(request)
  const { revision, idempotencyKey, ...fields } = endpoint.schema.parse(await body(request))
  if (endpoint.target) fields[endpoint.target] = (endpoint.target === 'userId' ? platformId : uuid).parse(id)
  const outcome = await service.command(actor, {
    action: endpoint.action,
    payload: { subsiteId, ...fields },
    ...(revision === undefined ? {} : { expectedRevision: revision }),
    ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
  })
  if (outcome.ok === false) return reply(request, outcome)
  const { revision: next, extra } = outcome.data
  return reply(request, { ...outcome, data: { revision: next, ...extra } }, endpoint.created ? 201 : 200)
}

async function publicRoute(request: Request, parts: string[]) {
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

export async function subsiteRequest(request: Request, parts: string[], scope: 'management' | 'public') {
  const isRead = request.method === 'GET' || request.method === 'HEAD'
  if (!isRead && !sameOrigin(request)) {
    return failure(request, 'FORBIDDEN', 'Same-origin request required')
  }
  try {
    if (scope === 'public') return await publicRoute(request, parts)
    const user = await viewer()
    if (!user) return failure(request, 'UNAUTHORIZED', 'Authentication is required')
    if (parts.length > 3) return missing(request)
    if (parts.length) uuid.parse(parts[0])
    const service = await createApiSubsiteService()
    const actor = { userId: String(user.id) }
    return isRead ? await read(request, service, actor, parts) : await write(request, service, actor, parts)
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return failure(request, 'VALIDATION_FAILED', 'Invalid parameters or JSON body')
    }
    return failure(request, 'INTERNAL_ERROR', 'Unable to complete the request')
  }
}
