import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { migrations } from '@/migrations'
import { cardsFor } from '@/packages/discovery/search'

const { database } = vi.hoisted(() => ({ database: vi.fn() }))
vi.mock('@/packages/storage/server', () => ({ database }))
vi.mock('@/packages/identity/session', () => ({ viewer: async () => null }))
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: (parts: TemplateStringsArray) => parts.join('') }))

it('seeks public samples in card order and preserves cards on rollback', async () => {
  const db = new DatabaseSync(':memory:')
  try {
    const args = {
      db: { run: (sql: string) => db.exec(sql) },
    } as unknown as Parameters<typeof migrations[number]['up']>[0]
    for (const migration of migrations) await migration.up(args)
    db.exec(`INSERT INTO users(id,email,role,username) VALUES (1,'writer@example.test','creator','writer');
      INSERT INTO knowledge_bases(id,title,description,category,price30,price365,creator_id,sale_status)
        VALUES (1,'A','Intro','Reading',100,0,1,'active'), (2,'B','Intro','Reading',100,0,1,'active');
      INSERT INTO product_versions(id,base_id,title,description,category,price30,price365,status)
        SELECT id,id,title,description,category,price30,price365,'approved' FROM knowledge_bases;
      UPDATE knowledge_bases SET effective_version_id=id;
      WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<200)
      INSERT INTO notes(base_id,title,summary,body,audience,status,position)
        SELECT id,'Members','','','members','published',i FROM knowledge_bases CROSS JOIN seq;
      INSERT INTO notes(id,base_id,title,summary,body,audience,status,position,restricted) VALUES
        (401,1,'Hidden','','','public','published',1,1), (402,2,'Draft','','','public','draft',1,0),
        (403,1,'First','','','public','published',201,0), (404,1,'Tie','','','public','published',201,0);
      ANALYZE`)

    let plan = ''
    database.mockResolvedValue({
      prepare: (sql: string) => ({
        bind(...params: SQLInputValue[]) {
          plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params).map(row => row.detail).join('\n')
          return { all: () => ({ results: db.prepare(sql).all(...params) }) }
        },
      }),
    })
    const bases = [1, 2].map(id => ({
      id, creator: 1, effectiveVersion: id, title: String(id), category: 'Reading', description: 'Intro',
      saleStatus: 'active' as const, saleBlocked: false, restricted: false, price30: 100, price365: 0,
      createdAt: '', updatedAt: '',
    }))
    const cards = await cardsFor(bases)
    expect(cards).toMatchObject([
      { noteCount: 202, publicNote: { id: 403, title: 'First' } },
      { noteCount: 200, publicNote: null },
    ])
    expect(plan).toMatch(/SEARCH .*notes_public_sample_idx/)
    expect(plan).not.toContain('TEMP B-TREE')
    // ANALYZE should count just the two eligible notes, not the draft, restricted or member rows.
    const stats = db.prepare("SELECT stat FROM sqlite_stat1 WHERE idx='notes_public_sample_idx'").get()
    expect(stats?.stat).toMatch(/^2 /)

    const migration = migrations.find(m => m.name === '20261226_030000_public_samples')!
    await migration.down(args)
    expect(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='notes_public_sample_idx'").get()).toBeUndefined()
    expect(await cardsFor(bases)).toEqual(cards)
  } finally {
    db.close()
  }
})
