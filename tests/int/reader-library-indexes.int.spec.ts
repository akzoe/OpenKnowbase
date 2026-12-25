import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { migrations } from '@/migrations'
import { api } from '@/packages/http'
import { readerLibrary } from '@/packages/reading/library'

const { database } = vi.hoisted(() => ({ database: vi.fn() }))
vi.mock('@/packages/storage/server', () => ({ database }))
vi.mock('@/packages/identity/session', () => ({ viewer: async () => ({ id: 2, role: 'reader' }) }))
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: (parts: TemplateStringsArray) => parts.join('') }))

// LIBRARY_BENCH=1 pnpm test:int tests/int/reader-library-indexes.int.spec.ts
const benchmark = process.env.LIBRARY_BENCH === '1'
const scales = [{ bases: 25, notes: 100, readers: 100, users: 5000, updates: 6 }]
if (benchmark) scales.push(
  { bases: 100, notes: 500, readers: 1000, users: 50000, updates: 25 },
  { bases: 10, notes: 5000, readers: 5000, users: 100000, updates: 235 },
)

function seed(db: DatabaseSync, { bases, notes, readers, users }: typeof scales[number]) {
  const seq = (n: number) => `WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<${n})`
  db.exec(`BEGIN;
    ${seq(users)} INSERT INTO users(id,email,role)
      SELECT i,'reader'||i||'@example.test',CASE WHEN i=1 THEN 'creator' ELSE 'reader' END FROM seq;
    ${seq(bases)} INSERT INTO knowledge_bases(id,title,description,category,price30,price365,creator_id,sale_status)
      SELECT i,'KB'||i,'Description','Writing',100,900,1,'active' FROM seq;
    INSERT INTO product_versions(id,base_id,title,description,category,price30,price365,status)
      SELECT id,id,title,description,category,price30,price365,'approved' FROM knowledge_bases;
    UPDATE knowledge_bases SET effective_version_id=id;
    ${seq(notes)} INSERT INTO notes(id,base_id,title,summary,body,audience,status,position,restricted,published_at)
      SELECT (id-1)*${notes}+i,id,'Note'||i,'Summary',printf('%01024d',i),'members',
        CASE WHEN i%13=0 THEN 'draft' ELSE 'published' END,i%50,i%37=0,
        strftime('%Y-%m-%dT%H:%M:%fZ','2025-01-01','+'||(i*365/${notes})||' days')
      FROM knowledge_bases CROSS JOIN seq;
    INSERT INTO orders(id,reference,buyer_id,base_id,title,version_id,amount,term_days,status,provider,paid_at)
      SELECT id,'ord'||id,2,id,title,id,900,365,'paid','sandbox','2025-01-01' FROM knowledge_bases;
    INSERT INTO grants(buyer_id,base_id,order_id,starts_at,ends_at)
      SELECT buyer_id,base_id,id,paid_at,'2099-01-01' FROM orders;
    ${seq(readers)} INSERT INTO reading_history(reader_id,base_id,note_id,opened_at,key)
      SELECT i+1,id,(id-1)*${notes}+1,'2025-12-12T00:00:00.000Z',(i+1)||':'||id FROM knowledge_bases CROSS JOIN seq;
    COMMIT; ANALYZE;`)
}

async function measure(db: DatabaseSync, plan: string) {
  async function median(run: () => unknown, write = false) {
    const times = []
    for (let i = 0; i < 21; i++) {
      if (write) db.exec('BEGIN')
      const start = performance.now()
      await run()
      times.push(performance.now() - start)
      if (write) db.exec('ROLLBACK')
    }
    return times.sort((a, b) => a - b)[10]
  }
  const insert = (sql: string) => median(() => db.exec(sql), true)
  console.log(plan, {
    libraryMs: await median(() => readerLibrary(2)),
    history1kMs: await insert(`INSERT INTO reading_history(reader_id,base_id,note_id,opened_at,key)
      SELECT id,1,1,'2026-01-01',id||':1' FROM users ORDER BY id DESC LIMIT 1000`),
    published1kMs: await insert(`INSERT INTO notes(base_id,title,summary,body,audience,status,position,published_at)
      SELECT base_id,title,summary,body,audience,'published',position,published_at FROM notes LIMIT 1000`),
    bytes: db.prepare(`SELECT name,sum(pgsize) AS size FROM dbstat
      WHERE name IN ('reading_history_reader_base_idx','notes_published_updates_idx') GROUP BY name`).all(),
  })
}

it.each(scales)('indexes library lookups reversibly ($bases bases × $notes notes × $readers readers)', async scale => {
  const db = new DatabaseSync(':memory:')
  try {
    let query = ''
    database.mockResolvedValue({ prepare(sql: string) {
      query = sql
      return { bind: (...args: SQLInputValue[]) => ({ all: () => ({ results: db.prepare(sql).all(...args) }) }) }
    } })
    const args = { db: { run: (sql: string) => db.exec(sql) } } as unknown as Parameters<typeof migrations[number]['up']>[0]
    const library = migrations.find(m => m.name === '20261226_010000_reader_library')!
    for (const migration of migrations) {
      if (migration === library) break
      await migration.up(args)
    }
    seed(db, scale)
    const response = async () => {
      const result = await api.request('/api/v2/account/library', { headers: { 'x-request-id': 'index-test' } })
      expect(result.status).toBe(200)
      return result.json()
    }
    const explain = () => db.prepare(`EXPLAIN QUERY PLAN ${query}`).all(2).map(row => row.detail).join('\n')
    const before = await response()
    const shelf = await readerLibrary(2)
    expect(shelf).toHaveLength(scale.bases)
    expect(shelf[0]).toMatchObject({ baseId: 1, recent: { id: 1 }, updates: scale.updates })
    expect(before).toMatchObject({ data: shelf })
    if (benchmark) await measure(db, explain())

    const start = performance.now()
    await library.up(args)
    if (benchmark) console.log('index build (ms)', performance.now() - start)
    db.exec('ANALYZE')
    expect(await response()).toEqual(before)
    const plan = explain()
    expect(plan).toContain('reading_history_reader_base_idx (reader_id=? AND base_id=?)')
    expect(plan).toContain('notes_published_updates_idx (base_id=? AND published_at>?)')
    if (benchmark) await measure(db, plan)

    await library.down(args)
    expect(db.prepare(`SELECT name FROM sqlite_schema WHERE name IN
      ('reading_history_reader_base_idx','notes_published_updates_idx')`).all()).toEqual([])
    expect(await response()).toEqual(before)
  } finally {
    db.close()
  }
}, 30000)
