import { afterAll, beforeAll, expect, it } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { openSubsite } from '@/packages/subsites/create'

let db: D1Database
let dispose: () => Promise<void>

beforeAll(async () => {
  const proxy = await getPlatformProxy<{ D1: D1Database }>({ persist: false, remoteBindings: false, envFiles: [] })
  db = proxy.env.D1
  dispose = proxy.dispose
  await db.batch([
    'CREATE TABLE users (id INTEGER PRIMARY KEY, role TEXT, disabled INTEGER)',
    `INSERT INTO users VALUES (1, 'creator', 0), (2, 'admin', 0)`,
    'CREATE TABLE subsites (id TEXT PRIMARY KEY, state TEXT)',
    `INSERT INTO subsites VALUES
      ('b', '{"site":{"id":"b","updatedAt":"2026-01-01"},"members":[{"userId":"1"}]}'),
      ('a', '{"site":{"id":"a","updatedAt":"2026-01-01","ownerId":"1"},"members":[{"userId":"1"}]}'),
      ('c', '{"site":{"id":"c","updatedAt":"2026-01-02"},"members":[]}')`,
    'CREATE TABLE subsite_changes (subsite_id TEXT, revision INTEGER, audit TEXT, version_no INTEGER, snapshot TEXT)',
    `INSERT INTO subsite_changes VALUES
      ('a', 1, '{"id":"first"}', 1, '{"name":"original"}'),
      ('a', 2, '{"id":"draft"}', NULL, NULL),
      ('a', 3, '{"id":"latest"}', 2, '{"name":"updated"}'),
      ('b', 4, '{"id":"other"}', 1, '{}')`,
  ].map((sql) => db.prepare(sql)))
}, 30000)

afterAll(async () => { await dispose?.() })

// Count list executions on the local binding, excluding service authorization reads.
function measuredService(calls: string[]) {
  return openSubsite({
    prepare(sql: string) {
      const query = db.prepare(sql)
      if (!/LIMIT \? OFFSET \?|^\s*SELECT COUNT\(\*\)/.test(sql)) return query
      return {
        bind(...args: unknown[]) {
          const statement = query.bind(...args)
          return {
            statement,
            all() { calls.push('all'); return statement.all() },
            first() { calls.push('first'); return statement.first() },
          }
        },
      }
    },
    batch(entries: { statement: D1PreparedStatement }[]) {
      calls.push(`batch:${entries.length}`)
      return db.batch(entries.map(({ statement }) => statement))
    },
  } as unknown as D1Database)
}

it.each([
  { list: 'member', total: 2, row: { id: 'b' } },
  { list: 'admin', total: 3, row: { id: 'a' } },
  { list: 'audit', total: 3, row: { id: 'draft' } },
  { list: 'versions', total: 2, row: { id: 'first', versionNo: 1, snapshot: { name: 'original' } } },
])('batches the $list page and filtered count even past the last page', async ({ list, total, row }) => {
  const calls: string[] = []
  const service = measuredService(calls)
  const owner = { userId: '1' }
  for (const page of [2, 5]) {
    const pagination = { page, limit: 1 }
    const result = list === 'versions' ? await service.listVersions(owner, 'a', pagination)
      : list === 'audit' ? await service.listAudit(owner, 'a', pagination)
      : await service.listSubsites(list === 'admin' ? { userId: '2' } : owner, pagination)
    expect(result).toMatchObject({ ok: true, data: { rows: page === 2 ? [row] : [], total } })
    expect.soft(calls, `page ${page}`).toEqual(['batch:2'])
    calls.length = 0
  }
})
