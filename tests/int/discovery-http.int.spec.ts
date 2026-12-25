import { afterEach, expect, it, vi } from 'vitest'
import { GET } from '@/app/(frontend)/api/discovery/route'
import { api } from '@/packages/http'

const discover = vi.hoisted(() => vi.fn())
vi.mock('@/packages/storage/server', () => ({}))
vi.mock('@/packages/discovery/search', async importOriginal => ({
  ...await importOriginal<typeof import('@/packages/discovery/search')>(), discover,
}))

afterEach(() => {
  vi.restoreAllMocks()
  discover.mockReset()
})

const site = 'https://catalog.example/api'
const headers = { 'x-request-id': 'catalog.test-1' }

it('projects the same discovery feed for both routes and serializes v2 only once', async () => {
  const data = { categories: [{ name: '设计' }], knowledgeBases: [{ id: '1', title: '排版' }], hasMore: false }
  discover.mockResolvedValue({ ...data, selectedCategory: data.categories[0], hasUndisplayedMatches: true })
  const query = `?q=+${'书'.repeat(81)}&q=other&category=${'a'.repeat(129)}&sort=latest&page=51&page=1`
  const legacy = await GET(new Request(site + '/discovery' + query, { headers }))
  const serialize = vi.spyOn(Response, 'json')
  const v2 = await api.request(site + '/v2/discovery' + query, { headers })
  expect(serialize).toHaveBeenCalledTimes(1)
  const options = { q: '书'.repeat(80), category: 'a'.repeat(128), sort: 'latest', page: 50 }
  expect(discover.mock.calls).toEqual([[options], [options]])
  for (const response of [legacy, v2]) {
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/json')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  }
  expect(legacy.headers.has('x-request-id')).toBe(false)
  expect(await legacy.text()).toBe(JSON.stringify(data))
  expect(v2.headers.get('x-request-id')).toBe('catalog.test-1')
  expect(await v2.text()).toBe(JSON.stringify({ data, error: null, meta: { requestId: 'catalog.test-1' } }))
})

it('keeps discovery load failures private with the original message and a fresh v2 request ID', async () => {
  discover.mockRejectedValue(new Error('private detail'))
  const legacy = await GET(new Request(site + '/discovery'))
  const v2 = await api.request(site + '/v2/discovery', { headers: { 'x-request-id': 'invalid id' } })
  for (const response of [legacy, v2]) {
    expect(response.status).toBe(500)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  }
  const message = 'Couldn’t load knowledge bases. Try again later.'
  expect(await legacy.json()).toEqual({ error: message })
  const requestId = v2.headers.get('x-request-id')
  expect(requestId).toMatch(/^[a-f0-9-]{36}$/)
  expect(await v2.json()).toEqual({ data: null, error: { code: 'INTERNAL_ERROR', message }, meta: { requestId } })
})
