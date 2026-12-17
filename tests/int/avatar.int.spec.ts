// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DELETE, GET, POST } from '@/app/(frontend)/api/v1/account/avatar/route'
import { pixel } from '../helpers/avatar'

const { viewer, store } = vi.hoisted(() => ({
  viewer: vi.fn(),
  store: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
}))
vi.mock('@/packages/identity/session', () => ({ viewer }))
vi.mock('@/packages/storage/server', () => ({ avatarBucket: async () => store }))

const origin = 'https://reader.example'
const path = `${origin}/api/v1/account/avatar`

function upload(file: Blob, source = origin, extra = false) {
  const form = new FormData()
  form.set('file', file, 'avatar.png')
  if (extra) form.set('userId', '97')
  return new Request(path, { method: 'POST', body: form, headers: { origin: source } })
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('OKB_SITE_URL', origin)
  viewer.mockResolvedValue({ id: 19 })
})

afterEach(() => { vi.unstubAllEnvs() })

describe('private account avatar', () => {
  it('rejects missing sessions, foreign origins, non-raster files, wrong MIME and excessive size', async () => {
    const png = new Blob([new Uint8Array(pixel)], { type: 'image/png' })
    viewer.mockResolvedValueOnce(null)
    expect((await POST(upload(png))).status).toBe(401)
    expect((await POST(upload(png, 'https://other.example'))).status).toBe(403)
    expect((await DELETE(new Request(path, { method: 'DELETE' }))).status).toBe(403)
    expect((await POST(upload(png, origin, true))).status).toBe(400)
    expect((await POST(upload(new Blob(['<svg/>'], { type: 'image/png' })))).status).toBe(400)
    expect((await POST(upload(new Blob([png], { type: 'image/jpeg' })))).status).toBe(400)
    const large = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/webp' })
    expect((await POST(upload(large))).status).toBe(413)
    expect(store.put).not.toHaveBeenCalled()
    expect(store.delete).not.toHaveBeenCalled()
  })

  it('writes, reads and removes only the current user’s object', async () => {
    store.put.mockResolvedValue({ version: 'v1' })
    const png = new Blob([new Uint8Array(pixel)], { type: 'image/png' })
    const response = await POST(upload(png))
    expect(await response.json()).toMatchObject({ data: { avatarUrl: '/api/v1/account/avatar?v=v1' } })
    expect(store.put).toHaveBeenCalledWith('avatars/19', await png.arrayBuffer(), {
      httpMetadata: { contentType: 'image/png' },
    })
    store.get.mockResolvedValue({ httpMetadata: { contentType: 'image/png' }, arrayBuffer: () => png.arrayBuffer() })
    const image = await GET(new Request(`${path}?userId=97`))
    expect(store.get).toHaveBeenCalledWith('avatars/19')
    expect(image.headers.get('content-type')).toBe('image/png')
    expect(image.headers.get('cache-control')).toContain('no-store')
    expect(Buffer.from(await image.arrayBuffer())).toEqual(pixel)
    expect((await DELETE(new Request(path, { method: 'DELETE', headers: { origin } }))).status).toBe(200)
    expect(store.delete).toHaveBeenCalledWith('avatars/19')
  })
})
