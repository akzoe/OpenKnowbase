// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as management from '@/app/api/v1/subsites/[[...segments]]/route'
import * as published from '@/app/api/v1/public/subsites/[...segments]/route'
import type { SubsiteRepository } from '@/lib/subsites/repository'
import { createSubsiteService } from '@/lib/subsites/service'

const { viewer, service } = vi.hoisted(() => ({ viewer: vi.fn(), service: vi.fn() }))
vi.mock('@/lib/auth', () => ({ viewer }))
vi.mock('@/lib/cms', () => ({ database: vi.fn() }))
vi.mock('@/lib/subsites/api-service', () => ({ createApiSubsiteService: service }))

const origin = 'https://example.test'
const siteId = 'b4f044cf-352e-4fd2-aea7-751ec73121be'
const pageId = 'a2e09893-8568-4655-9427-01d119277832'
const site = { id: siteId, ownerId: '7', slug: 'field-guide', name: 'Draft title' }
const repo = {
  isPlatformAdmin: vi.fn(), getMemberRole: vi.fn(), getSubsite: vi.fn(), getSubsiteBySlug: vi.fn(),
  listPages: vi.fn(), getVersion: vi.fn(), executeCommand: vi.fn(), insertPageView: vi.fn(),
}

function request(method: string, data?: unknown, source = origin, query = '') {
  return new Request(`${origin}/api/v1/subsites${query}`, {
    method,
    headers: { ...(source ? { origin: source } : {}), 'content-type': 'application/json', 'x-request-id': 'test-id' },
    body: data === undefined ? undefined : JSON.stringify(data),
  })
}

function route(...segments: string[]) {
  return { params: Promise.resolve({ segments }) }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('OKB_SITE_URL', origin)
  viewer.mockResolvedValue({ id: 7 })
  repo.getSubsite.mockResolvedValue(site)
  repo.isPlatformAdmin.mockResolvedValue(false)
  repo.executeCommand.mockResolvedValue({ status: 'ok', revision: 2, extra: { id: pageId } })
  service.mockResolvedValue(createSubsiteService(repo as unknown as SubsiteRepository))
})

afterEach(() => { vi.unstubAllEnvs() })

describe('subsite HTTP contract', () => {
  it('requires a viewer for management and a same-origin source on all writes', async () => {
    viewer.mockResolvedValue(null)
    expect((await management.GET(request('GET'), route())).status).toBe(401)
    expect((await management.POST(request('POST', {}, ''), route())).status).toBe(403)
    const denied = request('POST', { path: '/' }, 'https://other.example.test')
    expect((await published.POST(denied, route(site.slug, 'views'))).status).toBe(403)
    expect(service).not.toHaveBeenCalled()
  })

  it('accepts a numeric owner ID, derives the actor and reports duplicate commands', async () => {
    const data = { name: '图鉴', slug: site.slug, ownerId: 7, idempotencyKey: 'create-1' }
    repo.executeCommand.mockResolvedValueOnce({
      status: 'replayed', revision: 1, extra: { subsiteId: siteId, slug: site.slug },
    })
    const result = await management.POST(request('POST', data), route())
    expect(result.status).toBe(200)
    expect(await result.json()).toMatchObject({
      data: { subsiteId: siteId, revision: 1 }, meta: { replayed: true, requestId: 'test-id' }, error: null,
    })
    expect(repo.executeCommand).toHaveBeenCalledWith({
      action: 'create_subsite', actorId: '7', idempotencyKey: 'create-1',
      payload: { slug: site.slug, name: '图鉴', ownerId: '7' },
    })
    expect((await management.POST(request('POST', { ...data, ownerId: 8 }), route())).status).toBe(403)
  })

  it('restricts membership and publish commands to authorized actors', async () => {
    viewer.mockResolvedValue({ id: 8 })
    repo.getMemberRole.mockResolvedValueOnce(null).mockResolvedValue('editor')
    expect((await management.GET(request('GET'), route(siteId))).status).toBe(404)
    const publish = await management.POST(request('POST', { revision: 1 }), route(siteId, 'publish'))
    expect(publish.status).toBe(403)
    const remove = await management.DELETE(request('DELETE'), route(siteId, 'members', '9'))
    expect(remove.status).toBe(403)
    expect(repo.executeCommand).not.toHaveBeenCalled()
  })

  it('validates nested fields, unique order, revisions and target IDs before dispatch', async () => {
    const invalid = [
      ['pages', { key: 'home', title: '首页', blocks: [{ kind: 'text', text: 'ok', html: true }] }],
      ['navigation', { label: '目录', target: { kind: 'group', pageId } }],
      ['placements', { label: '产品', resource: { kind: 'product', resourceId: -1 } }],
      ['pages/reorder', { revision: 1, ids: [pageId, pageId] }],
      ['publish', { revision: 1, actorId: 8 }],
      ['publish', {}],
    ] as const
    for (const [path, data] of invalid) {
      const result = await management.POST(request('POST', data), route(siteId, ...path.split('/')))
      expect(result.status).toBe(400)
    }
    expect((await management.PATCH(request('PATCH', { revision: 1 }), route(siteId, 'config'))).status).toBe(400)
    expect((await management.DELETE(request('DELETE'), route(siteId, 'pages', 'invalid'))).status).toBe(400)
    expect(repo.executeCommand).not.toHaveBeenCalled()
  })

  it('keeps command metadata outside the payload and maps conflicts to HTTP 409', async () => {
    const data = { revision: 1, label: '图鉴', resource: { kind: 'knowledgeBase', resourceId: 9 } }
    const created = await management.POST(request('POST', data), route(siteId, 'placements'))
    expect(created.status).toBe(201)
    expect(await created.json()).toMatchObject({ data: { id: pageId, revision: 2 } })
    expect(repo.executeCommand).toHaveBeenCalledWith({
      action: 'create_placement', expectedRevision: 1, actorId: '7',
      payload: { subsiteId: siteId, resourceKind: 'knowledgeBase', resourceId: '9', label: '图鉴' },
    })
    repo.executeCommand.mockResolvedValueOnce({ status: 'conflict', code: 'STALE', revision: 2 })
    const stale = await management.PATCH(request('PATCH', { revision: 1, title: '首页' }), route(siteId, 'pages', pageId))
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: { code: 'CONFLICT', details: { revision: 2 } } })
  })

  it('paginates management results without caching private data', async () => {
    repo.listPages.mockResolvedValue({ rows: [{ id: pageId }], total: 3 })
    const response = await management.GET(request('GET', undefined, origin, '?page=2&limit=1'), route(siteId, 'pages'))
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(await response.json()).toMatchObject({ data: [{ id: pageId }], meta: { total: 3, page: 2, limit: 1 } })
    expect(repo.listPages).toHaveBeenCalledWith(siteId, { page: 2, limit: 1 })
  })

  it('shows only published snapshots and records anonymous views of known pages', async () => {
    viewer.mockResolvedValue(null)
    repo.getSubsiteBySlug.mockResolvedValueOnce({ ...site, status: 'offline' })
      .mockResolvedValue({ ...site, status: 'published', currentVersionNo: 1 })
    repo.getVersion.mockResolvedValue({ versionNo: 1, snapshot: { name: '图鉴', pages: [{ id: pageId }] } })
    expect((await published.GET(request('GET'), route(site.slug))).status).toBe(404)
    const result = await published.GET(request('GET'), route(site.slug))
    expect(result.status).toBe(200)
    expect(await result.text()).not.toContain('Draft title')
    const views = route(site.slug, 'views')
    expect((await published.POST(request('POST', { pageId: siteId, path: '/' }), views)).status).toBe(400)
    expect((await published.POST(request('POST', { pageId, path: '/' }), views)).status).toBe(202)
    expect(repo.insertPageView).toHaveBeenCalledTimes(1)
    expect(repo.insertPageView).toHaveBeenCalledWith({ subsiteId: siteId, pageId, path: '/', viewerId: null })
  })
})
