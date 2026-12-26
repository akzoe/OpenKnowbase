import { sqliteD1Adapter } from '@payloadcms/db-d1-sqlite'
import { BasePayload, buildConfig } from 'payload'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { KnowledgeBases, Notes, ProductVersions } from '@/collections/Domain'
import { Users } from '@/collections/Users'
import { productWorkspace } from '@/packages/publishing/workspace'
import { getCreator, getCreatorByUsername } from '@/packages/reading/catalog'

const payload = new BasePayload()
const queries: { sql: string; params: unknown[] }[] = []
let dispose: () => Promise<void>
vi.mock('@/packages/storage/server', () => ({ cms: async () => payload }))
vi.mock('@/packages/publishing/author', () => ({ ownedBase: async (id: number) => ({ id }) }))

beforeAll(async () => {
  const proxy = await getPlatformProxy<{ D1: D1Database }>({ persist: false, remoteBindings: false, envFiles: [] })
  dispose = proxy.dispose
  const db = proxy.env.D1
  await db.batch([
    `CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT UNIQUE, role TEXT, disabled INTEGER,
      display_name TEXT, bio TEXT, created_at TEXT, updated_at TEXT)`,
    `INSERT INTO users (id, username, role, disabled) VALUES (1, 'writer', 'creator', 0)`,
    `CREATE TABLE product_versions (id INTEGER PRIMARY KEY, base_id INTEGER, title TEXT, description TEXT,
      category TEXT, status TEXT, reason TEXT, created_at TEXT, price30 NUMERIC, price365 NUMERIC)`,
    `INSERT INTO product_versions (id, base_id) VALUES (1,1),(2,1),(3,1),(4,1),(5,1),(6,1),(7,2)`,
    `CREATE TABLE notes (id INTEGER PRIMARY KEY, base_id INTEGER, title TEXT, status TEXT, restricted INTEGER,
      audience TEXT, position NUMERIC, created_at TEXT, updated_at TEXT)`,
  ].map(sql => db.prepare(sql)))
  const config = buildConfig({
    collections: [Users, KnowledgeBases, ProductVersions, Notes],
    secret: crypto.randomUUID(),
    telemetry: false,
    typescript: { autoGenerate: false },
    db: sqliteD1Adapter({
      binding: db,
      push: false,
      logger: { logQuery: (sql, params) => queries.push({ sql, params }) },
    }),
  })
  await payload.init({ config })
}, 30000)

afterAll(async () => {
  await payload.destroy()
  await dispose?.()
})
beforeEach(() => { queries.length = 0 })

function expectBoundedReads(table: string, reads: number, limit: number) {
  const statements = queries.filter(({ sql }) => sql.includes(table))
  expect(statements.map(({ sql }) => sql)).toHaveLength(reads)
  for (const { sql, params } of statements) {
    expect(sql).not.toMatch(/\bcount\s*\(/i)
    expect(sql).toMatch(/limit \?$/i)
    expect(params.at(-1)).toBe(limit)
  }
}

it('reads one creator without counting matches', async () => {
  expect(await getCreator(1)).toEqual({ id: 1, username: 'writer', displayName: 'writer', bio: '' })
  expect(await getCreatorByUsername('writer')).toMatchObject({ id: 1 })
  expect(await getCreator(2)).toBeNull()
  expectBoundedReads('users', 3, 1)
})

it('reads only the five newest versions for the requested base without counting matches', async () => {
  const { versions } = await productWorkspace(1)
  expect(versions.map(version => version.id)).toEqual([6, 5, 4, 3, 2])
  expectBoundedReads('product_versions', 1, 5)
})
