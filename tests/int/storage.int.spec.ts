import { afterEach, expect, it, vi } from 'vitest'
import { GET } from '@/app/(frontend)/api/health/ready/route'

const cloud = vi.hoisted(() => ({
  native: vi.fn(),
  proxy: vi.fn(),
  loadPayload: vi.fn(() => ({})),
  loadConfig: vi.fn(() => ({})),
}))
vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: cloud.native }))
vi.mock('wrangler', () => ({ getPlatformProxy: cloud.proxy }))
vi.mock('payload', () => cloud.loadPayload())
vi.mock('@payload-config', () => cloud.loadConfig())

afterEach(() => {
  cloud.proxy.mockClear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('checks both schema probes on the current Worker without loading Payload or falling back to Wrangler', async () => {
  vi.stubEnv('OKB_LOCAL', '')
  vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' })
  const first = vi.fn().mockResolvedValue(null)
  const D1 = {
    prepare: vi.fn(() => ({ first })),
    batch: (probes: { first: () => Promise<unknown> }[]) => Promise.all(probes.map(async probe => {
      await probe.first()
      return { success: true, results: [] }
    })),
  }
  cloud.native.mockReturnValue({ env: { D1 } })
  expect((await GET()).status).toBe(200)
  expect(first).toHaveBeenCalledTimes(2)

  first.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('disconnected'))
  expect((await GET()).status).toBe(503)
  cloud.native.mockReturnValue({ env: {} })
  expect((await GET()).status).toBe(503)
  cloud.native.mockImplementation(() => {
    throw new Error('no request context')
  })
  expect((await GET()).status).toBe(503)
  expect(cloud.proxy).not.toHaveBeenCalled()
  expect(cloud.loadConfig).not.toHaveBeenCalled()
  expect(cloud.loadPayload).not.toHaveBeenCalled()
})

it('shares local D1 and R2 without loading Payload even with the migration flag set', async () => {
  vi.stubEnv('OKB_LOCAL', '1')
  vi.stubEnv('OKB_REMOTE_MIGRATE', '1')
  vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' })
  vi.stubGlobal('openKnowbaseLocalContext', undefined)
  const env = { D1: {}, R2: {} }
  cloud.proxy.mockResolvedValue({ env })
  const { database, avatarBucket } = await import('@/packages/storage/server')
  const [db, bucket] = await Promise.all([database(), avatarBucket()])
  expect(cloud.proxy).toHaveBeenCalledExactlyOnceWith({ environment: undefined, remoteBindings: false })
  expect(db).toBe(env.D1)
  expect(bucket).toBe(env.R2)
  expect(cloud.loadConfig).not.toHaveBeenCalled()
  expect(cloud.loadPayload).not.toHaveBeenCalled()
})
