import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { migrations } from '@/migrations'
import { importFixtures, initializeFixtures } from '../../scripts/staging-init.mjs'

vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: (parts: TemplateStringsArray) => parts.join('') }))

it('checks the staging receipt instead of parsing Wrangler upload progress', () => {
  const run = vi.fn((...args: string[]): string => args.includes('--file')
    ? '├ Checking if file needs uploading\n[{"success":true}]'
    : '[{"results":[{"receipts":1}]}]')
  importFixtures(run, 'fixtures.sql')
  expect(run).toHaveBeenCalledTimes(2)
  expect(run.mock.calls[0]).toContain('--file')
  expect(run.mock.calls[1]).toContain('--command')
  run.mockReturnValue('[{"results":[{"receipts":0}]}]')
  expect(() => importFixtures(run, 'fixtures.sql')).toThrow()
})

let db: D1Database
const target = {
  allowed: (sql: string) => db.prepare(sql).first('allowed'),
  batch: (statements: string[]) => db.batch(statements.map(sql => db.prepare(sql))),
}
let dispose: () => Promise<void>
beforeEach(async () => {
  const proxy = await getPlatformProxy<{ D1: D1Database }>({ remoteBindings: false, persist: false, envFiles: [] })
  dispose = proxy.dispose
  db = proxy.env.D1
  for (const migration of migrations) {
    const run = (sql: string) => db.prepare(sql).run()
    await migration.up({ db: { run } } as unknown as Parameters<typeof migration.up>[0])
  }
  await db.prepare('INSERT INTO payload_migrations(name,batch) VALUES(?,1)').bind(migrations.at(-1)!.name).run()
}, 30000)

afterEach(async () => dispose?.())

it('initializes four distinct staging users and one approved product only once', async () => {
  const save = vi.fn()
  await initializeFixtures(target, save)
  expect(new Set(save.mock.calls[0][0].map((account: { password: string }) => account.password)).size).toBe(4)
  await expect(initializeFixtures(target, save)).rejects.toThrow()
  expect(save).toHaveBeenCalledOnce()
  expect((await db.prepare('SELECT role FROM users WHERE disabled=0 ORDER BY id').all()).results.map(u => u.role))
    .toEqual(['admin', 'creator', 'reader', 'reader'])
  expect((await db.prepare(`SELECT audience FROM notes n JOIN knowledge_bases b ON b.id=n.base_id
    JOIN product_versions v ON v.id=b.effective_version_id JOIN creator_terms t ON t.creator_id=b.creator_id
    WHERE b.sale_status='active' AND n.status='published' AND v.status='approved' AND t.share_bps=8000
    ORDER BY position`).all()).results.map(n => n.audience)).toEqual(['public', 'members'])
  expect(await db.prepare('SELECT count(*) AS n FROM orders').first('n')).toBe(0)
  expect(await db.prepare("SELECT count(*) AS n FROM audit_events WHERE action='staging.initialize'").first('n')).toBe(1)
})

it('stops before writing when credentials cannot be saved and rolls back failed content', async () => {
  await expect(initializeFixtures(target, () => { throw Error('occupied') })).rejects.toThrow('occupied')
  await db.prepare(`CREATE TRIGGER fail_note BEFORE INSERT ON notes BEGIN SELECT RAISE(ABORT,'stop'); END`).run()
  const save = vi.fn()
  await expect(initializeFixtures(target, save)).rejects.toThrow(/stop/)
  expect(save).toHaveBeenCalledOnce()
  expect(await db.prepare('SELECT count(*) AS n FROM users').first('n')).toBe(0)
})

it('refuses a database populated after the initial read', async () => {
  await expect(initializeFixtures(target, () => db.prepare("INSERT INTO users(id,email) VALUES(99,'other@example.com')").run()))
    .rejects.toThrow()
  expect((await db.prepare('SELECT id FROM users').all()).results).toEqual([{ id: 99 }])
})
