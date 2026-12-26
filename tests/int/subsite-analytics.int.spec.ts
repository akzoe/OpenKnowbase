import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { up } from '@/migrations/20261214_100001_subsites'
import { openSubsite } from '@/packages/subsites/create'

vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: String.raw }))

const owner = { userId: '1' }
let db: D1Database
let dispose: () => Promise<void>
let site: string

beforeAll(async () => {
  const proxy = await getPlatformProxy<{ D1: D1Database }>({ persist: false, remoteBindings: false, envFiles: [] })
  db = proxy.env.D1
  dispose = proxy.dispose
  await up({ db: { run: (sql: string) => db.prepare(sql).run() } } as unknown as Parameters<typeof up>[0])
  await db.batch([
    db.prepare('CREATE TABLE users (id INTEGER PRIMARY KEY, role TEXT, disabled INTEGER)'),
    db.prepare("INSERT INTO users VALUES (1, 'creator', 0)"),
    db.prepare('CREATE TABLE orders (reference TEXT, status TEXT)'),
  ])
  async function create(slug: string) {
    const result = await openSubsite(db).createSubsite(owner, { slug, name: slug, ownerId: owner.userId })
    if (!result.ok) throw new Error(result.message)
    return result.data.subsiteId
  }
  site = await create('analytics')
  const other = await create('other')
  await db.prepare(`INSERT INTO subsite_views (id, subsite_id, page_id, path, viewed_at) VALUES
    ('1', ?1, 'a', '/', '2026-06-03T00:00:00.000Z'),
    ('2', ?1, 'b', '/', '2026-06-01T12:00:00.000Z'),
    ('3', ?1, NULL, '/', '2026-06-03T03:00:00.000Z'),
    ('4', ?1, 'a', '/', '2026-06-02T00:00:00.000Z'),
    ('5', ?1, 'a', '/', '2026-06-01T11:59:59.999Z'),
    ('6', ?2, 'b', '/', '2026-06-03T00:00:00.000Z')`).bind(site, other).run()
}, 30_000)

afterAll(async () => { await dispose?.() })
afterEach(() => { vi.restoreAllMocks() })

// Record one group per D1 execution, excluding the service's access checks.
async function analytics(now: string) {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(now))
  const calls: string[][] = []
  const service = openSubsite({
    prepare(sql: string) {
      const table = /FROM (subsite_views|subsite_orders)\b/i.exec(sql)?.[1]
      if (!table) return db.prepare(sql)
      return { bind(...args: unknown[]) {
        const statement = db.prepare(sql).bind(...args)
        return {
          table, statement,
          all() { calls.push([table]); return statement.all() },
          first() { calls.push([table]); return statement.first() },
        }
      } }
    },
    batch(group: { table: string; statement: D1PreparedStatement }[]) {
      calls.push(group.map(item => item.table))
      return db.batch(group.map(item => item.statement))
    },
  } as unknown as D1Database)
  const result = await service.analytics(owner, site)
  if (!result.ok) throw new Error(result.message)
  return { calls, pageViews: result.data.pageViews }
}

it('batches only view reads, includes the cutoff and counts null pages only in daily totals', async () => {
  const { calls, pageViews } = await analytics('2026-07-01T12:00:00.000Z')
  expect(pageViews).toEqual({
    total: 4,
    byDay: [
      { day: '2026-06-01', count: 1 },
      { day: '2026-06-02', count: 1 },
      { day: '2026-06-03', count: 2 },
    ],
    byPage: expect.arrayContaining([{ pageId: 'a', count: 2 }, { pageId: 'b', count: 1 }]),
  })
  expect(pageViews).toHaveProperty('byPage.length', 2)
  expect(calls).toEqual([['subsite_views', 'subsite_views'], ['subsite_orders']])
})

it('returns empty view groups when all views predate the cutoff', async () => {
  const { calls, pageViews } = await analytics('2026-08-01T12:00:00.000Z')
  expect(pageViews).toEqual({ total: 0, byDay: [], byPage: [] })
  expect(calls).toEqual([['subsite_views', 'subsite_views'], ['subsite_orders']])
})
