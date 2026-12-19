import * as fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import * as handlers from '@/app/api/v2/[[...path]]/route'
import { api } from '@/packages/http'
import { legalVersion } from '@/packages/legal/version'

const mocks = vi.hoisted(() => ({
  viewer: vi.fn(), library: vi.fn(), database: vi.fn(), find: vi.fn(), create: vi.fn(),
  readNote: vi.fn(), reviewRefund: vi.fn(), requestRefund: vi.fn(), emailResult: vi.fn(),
}))
vi.mock('@/packages/identity/session', () => ({ viewer: mocks.viewer, requireRole: mocks.viewer, requireUser: mocks.viewer }))
vi.mock('@/packages/reading/library', () => ({ readerLibrary: mocks.library }))
vi.mock('@/packages/storage/server', () => ({ database: mocks.database, cms: async () => ({ find: mocks.find, create: mocks.create }) }))
vi.mock('@/packages/reading/note', () => ({ readNote: mocks.readNote }))
vi.mock('@/packages/verification/email', () => ({ emailResult: mocks.emailResult }))
vi.mock('@/packages/payments/process', () => ({ reviewRefund: mocks.reviewRefund, requestRefund: mocks.requestRefund }))

const origin = 'https://example.test'
const base = origin + '/api/v2'
const product = { title: 'Field notes', description: 'A guide', category: 'Travel', price30: 100, price365: 0 }
function post(path: string, data: unknown, source = origin) {
  return handlers.POST(new Request(base + path, {
    method: 'POST', headers: { origin: source, 'content-type': 'application/json' }, body: JSON.stringify(data),
  }))
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('OKB_SITE_URL', origin)
  mocks.viewer.mockResolvedValue(null)
})
afterEach(() => vi.unstubAllEnvs())

describe('Hono site API', () => {
  const registered = api.routes.filter(route => route.method !== 'ALL')
  const routes = [...new Set(registered.map(r => r.method + ' ' + r.path))].sort()

  it('lists live method/path pairs once and serves the same legal version as registration', async () => {
    const response = await handlers.GET(new Request(base, { headers: { 'x-request-id': 'api.test-1' } }))
    expect(response.status).toBe(200)
    expect(response.headers.get('x-request-id')).toBe('api.test-1')
    expect(response.headers.get('cache-control')).toContain('no-store')
    const { data, meta } = z.object({
      data: z.object({ routes: z.array(z.string()) }), meta: z.object({ requestId: z.string() }),
    }).parse(await response.json())
    expect(meta.requestId).toBe('api.test-1')
    expect(data.routes).toEqual(expect.arrayContaining([
      'POST /api/v2/creator/knowledge-bases', 'GET /api/v2/orders', 'POST /api/v2/admin/governance',
      'POST /api/v2/subsites/:site/publish', 'POST /api/v2/write',
    ]))
    expect(data.routes).toEqual(routes)
    for (const method of new Set(registered.map(r => r.method))) {
      expect(handlers, method).toHaveProperty(method, expect.any(Function))
    }
    const legal = await api.request(base + '/legal/privacy')
    expect(await legal.json()).toMatchObject({ data: { id: 'privacy', legalVersion } })
    expect((await api.request(base + '/missing')).status).toBe(404)
  })

  it('rejects anonymous private reads and cross-origin writes across all registered resources', async () => {
    for (const route of routes) {
      const [method, template] = route.split(' ')
      const path = template.replace(/:[a-zA-Z]+/g, '1')
      if (method === 'GET') {
        if (!/^\/api\/v2\/(account|admin|creator|subsites|support)(\/|$)/.test(path)) continue
        expect((await api.request(path)).status, route).toBe(401)
      } else if (path !== '/api/v2/write') {
        const result = await api.request(path, { method, headers: { origin: 'https://other.test' } })
        expect(result.status, route).toBe(403)
      }
    }
    expect(mocks.database).not.toHaveBeenCalled()
    expect(mocks.create).not.toHaveBeenCalled()
  })

  const restricted = routes.filter(route => /^\w+ \/api\/v2\/(admin|creator)(\/|$)/.test(route))

  it('[L31] Next dispatches every protected method with the same denial as the internal router', async () => {
    const methods = [...new Set(restricted.map(route => route.split(' ')[0]))]
    expect(methods).toContain('PATCH')
    await fc.assert(fc.asyncProperty(
      fc.integer({ min: 1, max: 999999 }),
      fc.uuid(),
      fc.string({ maxLength: 32 }),
      async (id, trace, query) => {
        for (const method of methods) {
          const choices = restricted.filter(route => route.startsWith(method + ' '))
          const path = choices[id % choices.length].split(' ')[1].replace(/:\w+/g, String(id))
          const url = origin + path + '?' + new URLSearchParams({ q: query })
          const request = () => new Request(url, { method, headers: { origin, 'x-request-id': trace } })
          const handle = handlers[method as keyof typeof handlers]
          expect(handle, method).toBeTypeOf('function')
          const direct = await api.fetch(request())
          const throughNext = await handle(request())
          expect(direct.status).toBe(401)
          expect(throughNext.status).toBe(direct.status)
          expect(throughNext.headers.get('x-request-id')).toBe(trace)
          expect(await throughNext.json()).toEqual(await direct.json())
        }
      },
    ), { numRuns: 16 })
  })

  it.each(restricted)('checks the session before handling %s', async route => {
    const [method, template] = route.split(' ')
    const path = template.replace(/:\w+/g, '1')
    const handle = handlers[method as keyof typeof handlers]
    const request = () => handle(new Request(origin + path, {
      method, headers: { origin, 'x-request-id': 'role-test' },
    }))
    const role = path.startsWith('/api/v2/admin/') ? 'admin' : 'creator'
    mocks.viewer.mockResolvedValue({ id: 5, role, disabled: true })
    const denied = await request()
    expect(denied.status).toBe(401)
    expect(denied.headers.get('cache-control')).toContain('no-store')
    expect(denied.headers.get('x-request-id')).toBe('role-test')
    expect(await denied.json()).toMatchObject({
      data: null, error: { code: 'UNAUTHORIZED', message: expect.any(String) }, meta: { requestId: 'role-test' },
    })

    if (route === 'GET /api/v2/creator/invitation') return
    const wrongRole = route === 'POST /api/v2/creator/applications' ? 'creator' : 'reader'
    mocks.viewer.mockResolvedValue({ id: 5, role: wrongRole })
    const forbidden = await request()
    expect(forbidden.status).toBe(403)
    expect(await forbidden.json()).toMatchObject({ error: { code: 'FORBIDDEN' } })
    expect(mocks.database).not.toHaveBeenCalled()
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('keeps paid note previews locked and rejects malformed IDs before reading', async () => {
    mocks.readNote.mockResolvedValue({ id: 2, deliveryKind: 'locked_preview', excerpt: 'Preview' })
    const response = await api.request(base + '/notes/2')
    expect(await response.json()).toEqual(expect.objectContaining({
      data: { id: 2, deliveryKind: 'locked_preview', excerpt: 'Preview' },
    }))
    for (const id of ['-1', '0', '1e2', '9007199254740992']) {
      expect((await api.request(base + '/notes/' + id)).status).toBe(400)
    }
    expect(mocks.readNote).toHaveBeenCalledTimes(1)
  })

  it('uses only the session identity and never exposes account secrets or internal errors', async () => {
    mocks.viewer.mockResolvedValue({ id: 5, role: 'reader', email: 'private', sessions: [{}] })
    mocks.library.mockResolvedValue([])
    const account = await api.request(base + '/account/me')
    expect(await account.json()).toEqual(expect.objectContaining({ data: { user: { id: 5, role: 'reader' } } }))
    await api.request(base + '/account/library?buyer=6')
    expect(mocks.library).toHaveBeenCalledWith(5)
    mocks.library.mockRejectedValue(new Error('private database detail'))
    const failure = await api.request(base + '/account/library')
    expect(failure.status).toBe(500)
    expect(await failure.text()).not.toContain('private database detail')
  })

  it.each(['/admin/users', '/admin/finance/3', '/creator/dashboard', '/account/library', '/orders', '/support', '/subsites'])(
    'requires an active account for %s without redirecting', async path => {
      const response = await api.request(base + path)
      expect(response.status).toBe(401)
      expect(response.headers.has('location')).toBe(false)
      expect(await response.json()).toMatchObject({ error: { code: 'UNAUTHORIZED' } })
    },
  )

  it('rejects cross-origin writes, invalid JSON and untrusted ownership fields before persistence', async () => {
    const path = '/creator/knowledge-bases'
    mocks.viewer.mockResolvedValue({ id: 5, role: 'creator' })
    expect((await post(path, product, 'https://other.test')).status).toBe(403)
    expect((await api.request(base + path, { method: 'POST', headers: { origin }, body: '{}' })).status).toBe(415)
    expect((await api.request(base + path, {
      method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: '{',
    })).status).toBe(400)
    expect((await post(path, { ...product, creator: 6 })).status).toBe(400)
    expect(mocks.create).not.toHaveBeenCalled()
    mocks.create.mockResolvedValue({ id: 2, updatedAt: 'now', draft: product })
    const response = await post(path, product)
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual(expect.objectContaining({ data: { id: 2, updatedAt: 'now' } }))
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ creator: 5 }) }))
  })

  it('blocks other creators’ drafts and stale updates', async () => {
    mocks.viewer.mockResolvedValue({ id: 5, role: 'creator' })
    mocks.find.mockResolvedValueOnce({ docs: [] }).mockResolvedValueOnce({ docs: [{ id: 3, updatedAt: 'now' }] })
    const path = base + '/creator/knowledge-bases/3'
    expect((await api.request(path)).status).toBe(409)
    expect(mocks.find).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { equals: 3 }, creator: { equals: 5 }, archivedAt: { exists: false } },
    }))
    expect((await api.request(path, {
      method: 'PUT', headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ ...product, updatedAt: 'old', submit: true }),
    })).status).toBe(409)
    expect(mocks.database).not.toHaveBeenCalled()
  })

  it('separates refund requests from reviews, requiring the current application number', async () => {
    const path = '/admin/orders/order-7/refund'
    const decision = { decision: 'approve', reason: 'Checked', requestId: 7 }
    mocks.viewer.mockResolvedValue({ id: 5, role: 'reader' })
    expect((await post('/orders/order-7/refund', { reason: 'Duplicate' })).status).toBe(201)
    expect(mocks.requestRefund).toHaveBeenCalledWith('order-7', 'Duplicate')
    expect((await post(path, decision)).status).toBe(403)
    expect((await post('/creator/knowledge-bases', product)).status).toBe(403)
    mocks.viewer.mockResolvedValue({ id: 8, role: 'admin', disabled: true })
    expect((await post(path, decision)).status).toBe(401)
    mocks.viewer.mockResolvedValue({ id: 8, role: 'admin' })
    expect((await post(path, { ...decision, requestId: 0 })).status).toBe(400)
    expect((await post(path, decision)).status).toBe(200)
    expect(mocks.reviewRefund).toHaveBeenCalledTimes(1)
    expect(mocks.reviewRefund).toHaveBeenCalledWith('order-7', 'approve', 'Checked', 7)
  })

  it('retains verification consent and returns a JSON destination without a redirect', async () => {
    const input = { email: 'reader@example.org', consent: true, legalVersion, step: 'request' }
    mocks.emailResult.mockResolvedValueOnce({ challenge: 'demo' }).mockResolvedValueOnce({ redirectTo: '/account/library' })
    expect((await post('/auth/email/register', { ...input, consent: false })).status).toBe(400)
    expect((await post('/auth/email/register', input)).status).toBe(200)
    expect(mocks.emailResult.mock.calls[0][1].consent).toBe(true)
    const result = await post('/auth/email/register', {
      ...input, step: 'verify', challenge: crypto.randomUUID(), code: '123456', password: crypto.randomUUID(),
    })
    expect(await result.json()).toMatchObject({ data: { redirectTo: '/account/library' } })
  })

  it('keeps server script access separate from administrator sessions', async () => {
    vi.stubEnv('OKB_API_KEY', crypto.randomUUID())
    mocks.viewer.mockResolvedValue({ id: 8, role: 'admin' })
    const denied = await api.request(base + '/write?noteId=1')
    expect(denied.status).toBe(401)
    expect(denied.headers.get('cache-control')).toContain('no-store')
    expect(mocks.database).not.toHaveBeenCalled()
  })
})
