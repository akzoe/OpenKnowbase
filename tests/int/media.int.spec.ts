// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { pixel } from '../helpers/avatar'

// Exercises the registered @payloadcms/storage-r2 plugin chain in Node with the real
// Payload config, local D1 and the local R2 binding. Product rules stay intact:
// every user-facing write to media must remain denied; only overrideAccess writes work.
let payload: Awaited<ReturnType<typeof import('@/packages/storage/server').cms>>
let r2: R2Bucket
const createdIds: number[] = []
const probeName = 'vitest-probe-pixel.png'

function probeFile(name = probeName) {
  return { name, data: pixel, mimetype: 'image/png', size: pixel.length }
}

async function cleanByName(name: string) {
  const stale = await payload.find({
    collection: 'media', overrideAccess: true, depth: 0, pagination: false,
    where: { filename: { equals: name } },
  })
  for (const doc of stale.docs) {
    await payload.delete({ collection: 'media', id: doc.id, overrideAccess: true, depth: 0 }).catch(() => null)
  }
}

beforeAll(async () => {
  vi.stubEnv('PAYLOAD_SECRET', process.env.PAYLOAD_SECRET || crypto.randomUUID().replaceAll('-', ''))
  const { cms } = await import('@/packages/storage/server')
  const config = await import('@payload-config')
  payload = await cms()
  r2 = config.r2
  // Make the suite re-runnable on a shared local D1/R2 after a crashed run.
  for (const name of [probeName, 'vitest-dupe.png', 'vitest-dupe-1.png', 'vitest-denied.png']) {
    await cleanByName(name)
    const orphan = await r2.get(name)
    if (orphan) await r2.delete(name)
  }
})

afterAll(async () => {
  for (const id of createdIds) {
    await payload.delete({ collection: 'media', id, overrideAccess: true, depth: 0 }).catch(() => null)
  }
  await payload.destroy().catch(() => null)
  vi.unstubAllEnvs()
})

describe('media storage through the r2 plugin', () => {
  it('shares local D1 and R2 when separate bundles load the Payload configuration', async () => {
    const first = await import('@payload-config')
    vi.resetModules()
    const second = await import('@payload-config')
    expect(second).not.toBe(first)
    expect(second.d1 === first.d1).toBe(true)
    expect(second.r2 === first.r2).toBe(true)
    await second.default
  })

  it('writes the row and the object bytes, then removes both on delete', async () => {
    const doc = await payload.create({
      collection: 'media',
      overrideAccess: true,
      depth: 0,
      data: { alt: '集成测试像素' },
      file: probeFile(),
    })
    createdIds.push(doc.id)
    expect(doc.filename).toBe(probeName)
    expect(doc.mimeType).toBe('image/png')
    expect(doc.url).toBe(`/api/media/file/${probeName}`)

    const object = await r2.get(doc.filename as string)
    expect(object).toBeTruthy()
    expect(Buffer.from(await object!.arrayBuffer()).equals(pixel)).toBe(true)

    await payload.delete({ collection: 'media', id: doc.id, overrideAccess: true, depth: 0 })
    createdIds.splice(createdIds.indexOf(doc.id), 1)
    expect(await r2.get(doc.filename as string)).toBeNull()
    const gone = await payload.findByID({ collection: 'media', id: doc.id, overrideAccess: true, disableErrors: true })
    expect(gone).toBeNull()
  })

  it('suffixes duplicate filenames instead of overwriting the object', async () => {
    const first = await payload.create({
      collection: 'media', overrideAccess: true, depth: 0,
      data: { alt: '第一次' }, file: probeFile('vitest-dupe.png'),
    })
    const second = await payload.create({
      collection: 'media', overrideAccess: true, depth: 0,
      data: { alt: '第二次' }, file: probeFile('vitest-dupe.png'),
    })
    createdIds.push(first.id, second.id)
    expect(first.filename).toBe('vitest-dupe.png')
    expect(second.filename).toBe('vitest-dupe-1.png')
    expect(await r2.get(first.filename as string)).toBeTruthy()
    expect(await r2.get(second.filename as string)).toBeTruthy()
  })

  it('keeps user-facing writes and reads denied', async () => {
    await expect(
      payload.create({
        collection: 'media',
        overrideAccess: false,
        depth: 0,
        data: { alt: '不应成功' },
        file: probeFile('vitest-denied.png'),
      }),
    ).rejects.toThrow()
    expect(await r2.get('vitest-denied.png')).toBeNull()

    for (const user of [null, { role: 'reader' }, { role: 'creator' }, { role: 'admin', disabled: true }]) {
      await expect(
        payload.find({
          collection: 'media', overrideAccess: false, depth: 0, limit: 1,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          req: { user } as any,
        }),
      ).rejects.toThrow()
    }
  })
})
