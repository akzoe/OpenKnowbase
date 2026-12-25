// @vitest-environment node
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import * as fc from 'fast-check'
import { renderToReadableStream } from 'react-dom/server'
import ManagePage from '@/app/(frontend)/admin/kbs/[id]/page'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/packages/http'
import { migrations } from '@/migrations'
import * as sections from '@/migrations/20261218_060000_kb_sections'

const { database, viewer } = vi.hoisted(() => ({ database: vi.fn(), viewer: vi.fn() }))
vi.mock('@/packages/storage/server', () => ({ database }))
vi.mock('@/packages/identity/session', () => ({ viewer, requireRole: viewer }))
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: (parts: TemplateStringsArray) => parts.join('') }))
const origin = 'https://example.test'
const root = '/api/v2/admin/kbs'
const product = {
  title: 'Test',
  description: 'Notes',
  category: 'Reading',
  cover: null,
  price30: 199,
  price365: 0,
}
const fields = {
  title: 'Intro',
  summary: 'Preview',
  body: 'Members only',
  position: 1,
  audience: 'members',
  publish: false,
}
const deletion = { confirm: true, reason: '重复记录' }
let db: DatabaseSync
function statement(sql: string, args: SQLInputValue[] = []) {
  const all = () => ({ results: db.prepare(sql).all(...args) })
  return {
    bind: (...params: SQLInputValue[]) => statement(sql, params),
    first: () => db.prepare(sql).get(...args) ?? null,
    all,
  }
}

beforeEach(async () => {
  vi.stubEnv('OKB_SITE_URL', origin)
  viewer.mockResolvedValue({ role: 'admin', id: 1 })
  db = new DatabaseSync(':memory:')
  for (const m of migrations)
    await m.up({ db: { run: (sql: string) => db.exec(sql) } } as unknown as Parameters<typeof m.up>[0])
  db.exec(
    `INSERT INTO users(id,email,role) VALUES(1,'admin@example.test','admin'),(2,'writer@example.test','creator'),(3,'reader@example.test','reader')`,
  )
  database.mockResolvedValue({
    prepare: statement,
    batch(queries: ReturnType<typeof statement>[]) {
      db.exec('SAVEPOINT batch')
      try {
        const result = queries.map((q) => ({ ...q.all(), meta: db.prepare('SELECT changes() AS changes').get() }))
        db.exec('RELEASE batch')
        return result
      } catch (error) {
        db.exec('ROLLBACK TO batch; RELEASE batch')
        throw error
      }
    },
  })
})
afterEach(() => {
  db.close()
  vi.unstubAllEnvs()
})

type RecordData = { id: number; updatedAt: string; pending: number; version: number }
async function call(path = '', method = 'GET', data?: unknown, expected = 200) {
  const response = await api.request(origin + root + path, {
    method,
    body: JSON.stringify(data),
    headers: { origin, 'content-type': 'application/json' },
  })
  const value = (await response.json()) as { data: RecordData }
  expect(response.status, method + ' ' + path).toBe(expected)
  return value.data
}
const create = () => call('', 'POST', { ...product, creatorId: 2 }, 201)
const events = () => db.prepare('SELECT action,target,actor_id,reason FROM audit_events ORDER BY id').all()
async function list(filter: string) {
  const response = await api.request(origin + root + '?' + filter)
  expect(response.status).toBe(200)
  const result = (await response.json()) as { data: unknown }
  return result.data
}

describe('管理员知识库管理', () => {
  it('拒绝非管理员、伪造身份、禁用账户与无效归属，不产生审计', async () => {
    viewer.mockResolvedValue({ role: 'creator', id: 2 })
    await call('', 'POST', { ...product, creatorId: 2 }, 403)
    await call('/1/notes', 'GET', undefined, 403)
    viewer.mockResolvedValue({ role: 'admin', id: 1 })
    await call('', 'POST', { ...product, creatorId: 3 }, 409)
    await call('', 'POST', { ...product, creatorId: 2, actor: 1 }, 400)
    db.exec('UPDATE users SET disabled=1 WHERE id=1')
    await call('', 'POST', { ...product, creatorId: 2 }, 409)
    expect(events()).toHaveLength(0)
  })

  it('管理员审计失败时整批回滚，未写入半个待审版本', async () => {
    const path = '/' + (await create()).id
    const initial = await call(path)
    db.exec(`CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events
      BEGIN SELECT RAISE(ABORT,'audit unavailable'); END`)
    await call(path, 'PUT', { ...product, title: 'New', updatedAt: initial.updatedAt, submit: true }, 500)
    expect(await call(path)).toEqual(initial)
    expect(events()).toHaveLength(1)
  })

  it('[L29] public and archived rows and totals agree after each archive or restore', async () => {
    const ids: number[] = []
    for (let i = 0; i < 3; i++) {
      const { id } = await create()
      ids.push(id)
      if (i === 2) continue // Leave one unpublished draft.
      const path = '/' + id
      await call(path, 'PUT', { ...product, updatedAt: (await call(path)).updatedAt, submit: true })
      const { pending } = await call(path)
      const review = await api.request(origin + '/api/v2/admin/reviews/' + pending, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ decision: 'approved' }),
      })
      expect(review.status).toBe(200)
    }
    await fc.assert(fc.asyncProperty(
      fc.array(fc.integer({ min: 0, max: 2 }), { minLength: 1, maxLength: 7 }),
      async (toggles) => {
        db.exec('SAVEPOINT run')
        const archived = new Set<number>()
        try {
          for (const index of toggles) {
            const id = ids[index]
            const path = '/' + id
            const { updatedAt } = await call(path)
            if (archived.has(id)) {
              await call(path + '/restore', 'POST', { updatedAt })
              archived.delete(id)
            } else {
              await call(path, 'DELETE', { ...deletion, updatedAt })
              archived.add(id)
            }
            const visible = ids.slice(0, 2).filter(key => !archived.has(key))
            const stats = {
              total: ids.length, public: visible.length, published: visible.length,
              draft: Number(!archived.has(ids[2])), archived: archived.size,
            }
            const result = await list('visibility=public')
            expect(result, 'archive count after toggle').toMatchObject({ stats: { archived: stats.archived } })
            expect(result, 'public count after toggle').toMatchObject({ stats: { public: stats.public } })
            expect(result).toMatchObject({
              stats, knowledgeBases: visible.reverse().map(id => ({ id, status: 'PUBLISHED', visibility: 'PUBLIC' })),
            })
            expect(await list('archived=1')).toMatchObject({
              stats, knowledgeBases: ids.filter(key => archived.has(key)).reverse()
                .map(id => ({ id, status: 'ARCHIVED', visibility: 'PRIVATE' })),
            })
          }
        } finally {
          db.exec('ROLLBACK TO run; RELEASE run')
        }
      },
    ), { numRuns: 15, examples: [[[0, 2, 1, 2, 1, 0]]] })
  }, 30000)

  it('回收站计数和公开筛选随删除与恢复同步变化', async () => {
    const path = '/' + (await create()).id
    const { updatedAt } = await call(path)
    await call(path, 'PUT', { ...product, updatedAt, submit: true })
    const { pending } = await call(path)
    const review = await api.request(origin + '/api/v2/admin/reviews/' + pending, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approved' }),
    })
    expect(review.status).toBe(200)
    expect(await list('visibility=public')).toMatchObject({ stats: { public: 1, archived: 0 } })
    await call(path, 'DELETE', { ...deletion, updatedAt: (await call(path)).updatedAt })
    expect(await list('archived=1')).toMatchObject({
      knowledgeBases: [{ status: 'ARCHIVED', visibility: 'PRIVATE' }],
      stats: { public: 0, archived: 1, published: 0, draft: 0 },
    })
    for (const filter of ['archived=0', 'visibility=public', 'status=published'])
      expect(await list(filter)).toMatchObject({ knowledgeBases: [] })
    await call(path + '/restore', 'POST', { updatedAt: (await call(path)).updatedAt })
    expect(await list('status=published')).toMatchObject({
      knowledgeBases: [{ status: 'PUBLISHED', visibility: 'PUBLIC' }],
      stats: { public: 1, archived: 0, published: 1 },
    })
  })

  it('升级后旧笔记未分栏，跨库关联被拒绝，有栏目时拒绝降级', async () => {
    const args = { db: { run: (sql: string) => db.exec(sql), get: (sql: string) => db.prepare(sql).get() } }
    const down = () => sections.down(args as unknown as Parameters<typeof sections.down>[0])
    await down()
    await create()
    await create()
    db.exec(`INSERT INTO notes (base_id,title,summary,body,audience,status,position)
      VALUES (1,'Before','Summary','Body','members','published',2)`)
    await sections.up(args as unknown as Parameters<typeof sections.up>[0])
    expect(await call('/1/notes/1')).toMatchObject({ sectionId: null, title: 'Before', audience: 'members' })
    await call('/2/sections', 'POST', { title: 'Other', position: 0 }, 201)
    expect(() => db.exec('UPDATE notes SET section_id=1 WHERE id=1')).toThrow('Invalid note section')
    await expect(down()).rejects.toThrow('清空栏目')
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })

  it('送审后才能开售，保存草稿不改变生效版，删除和恢复都保留版本', async () => {
    const path = '/' + (await create()).id
    const { updatedAt } = await call(path)
    await call(path, 'PUT', { ...product, updatedAt, submit: true })
    const pending = await call(path)
    expect(pending.pending).toBeGreaterThan(0)
    await call(path, 'PUT', { ...product, updatedAt: pending.updatedAt, submit: true }, 409)
    await call(path, 'DELETE', { ...deletion, updatedAt: pending.updatedAt }, 409)
    const review = await api.request(origin + '/api/v2/admin/reviews/' + pending.pending, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approved' }),
    })
    expect(review.status).toBe(200)
    const approved = await call(path)
    await call(path + '/sale', 'PATCH', {
      status: 'active',
      version: approved.version,
      updatedAt: approved.updatedAt,
    })
    const active = await call(path)
    await call(path, 'PUT', { ...product, title: 'Revised', submit: false, updatedAt: active.updatedAt })
    const draft = await call(path)
    expect(draft).toMatchObject({ title: 'Test', draft: { title: 'Revised' }, saleStatus: 'active' })
    await call(path, 'DELETE', { ...deletion, updatedAt: draft.updatedAt })
    const archived = await call(path)
    expect(archived).toMatchObject({ archivedAt: expect.any(String), saleStatus: 'stopped' })
    await call(path + '/sections', 'POST', { title: 'No', position: 0 }, 409)
    await call(path + '/restore', 'POST', { updatedAt: archived.updatedAt })
    expect(await call(path)).toMatchObject({ archivedAt: null, version: approved.version, saleStatus: 'stopped' })
    expect(events()[0]).toMatchObject({ actor_id: 1, target: 'knowledge-base:1' })
    expect(events().at(-2)).toMatchObject({ action: 'admin.knowledge-base.archive', reason: '重复记录' })
  })

  it('仅栏目页统计篇数，内容列表和编辑器按栏目排序和编号读取本库的编号与标题', async () => {
    await create()
    await create()
    db.exec(`INSERT INTO kb_sections(base_id,title,position,updated_at) VALUES
      (1,'Last',2,'t'),(1,'Start',1,'t'),(1,'Empty',1,'t'),(2,'Other',0,'t')`)
    await call('/1/notes', 'POST', { ...fields, sectionId: 2 }, 201)
    const prepare = vi.fn(statement)
    database.mockResolvedValue({ prepare })
    async function render(query: Record<string, string>) {
      prepare.mockClear()
      const page = await ManagePage({ params: Promise.resolve({ id: '1' }), searchParams: Promise.resolve(query) })
      return new Response(await renderToReadableStream(page)).text()
    }
    const sectionQueries = () =>
      prepare.mock.calls.map(([sql]) => sql).filter((sql) => /FROM\s+kb_sections\b/i.test(sql))
    expect(await render({ tab: 'sections' })).toContain('Start · 1 篇')
    expect(await render({ tab: 'notes' })).toContain('Start')
    const queries = sectionQueries()
    const editor = await render({ tab: 'sections', note: '1' })
    expect(editor).toContain('<option value="2" selected="">Start</option>')
    expect(editor).not.toContain('Other')
    expect(queries).toHaveLength(1)
    expect(sectionQueries()).toEqual(queries)
    expect(queries[0]).not.toMatch(/\bnotes\b/i)
    expect(db.prepare(queries[0]).all(1)).toEqual([
      { id: 2, title: 'Start' },
      { id: 3, title: 'Empty' },
      { id: 1, title: 'Last' },
    ])
    await render({ tab: 'settings' })
    expect(sectionQueries()).toEqual([])
  })

  it('修改栏目、跨栏移动和发布笔记，拒绝跨库、旧表单、删除非空栏目和公开会员正文', async () => {
    await create()
    await create()
    const section = { title: 'Start', position: 1 }
    await call('/1/sections', 'POST', section, 201)
    await call('/1/sections', 'POST', section, 409)
    const first = await call('/1/sections/1')
    await call('/1/sections/1', 'PUT', { ...section, title: 'First', updatedAt: first.updatedAt })
    const updated = await call('/1/sections/1')
    await call('/2/notes', 'POST', { ...fields, sectionId: 1 }, 409)
    await call('/1/notes', 'POST', { ...fields, sectionId: 1 }, 201)
    const path = '/1/notes/1'
    const draft = await call(path)
    expect(await call('/1/notes')).toMatchObject([{ id: 1, status: 'draft', sectionId: 1 }])
    await call('/1/sections/1', 'DELETE', { ...deletion, updatedAt: updated.updatedAt }, 409)
    await call('/2/notes/1', 'GET', undefined, 404)
    const edit = { ...fields, sectionId: null, publish: true, updatedAt: draft.updatedAt }
    await call('/2/notes/1', 'PUT', edit, 409)
    await call(path, 'PUT', edit)
    const published = await call(path)
    expect(published).toMatchObject({ sectionId: null, status: 'published', body: fields.body })
    const before = events()
    await call(path, 'PUT', edit, 409)
    await call(path, 'PUT', { ...edit, updatedAt: published.updatedAt, audience: 'public' }, 409)
    await call(path, 'DELETE', { updatedAt: published.updatedAt }, 400)
    expect(events()).toEqual(before)
    await call('/1/sections/1', 'DELETE', { ...deletion, updatedAt: updated.updatedAt })
    await call(path, 'DELETE', { ...deletion, updatedAt: published.updatedAt })
    await call(path, 'GET', undefined, 404)
    expect(await call('/1/sections')).toEqual([])
    expect(await call('/1/notes')).toEqual([])
    expect(db.prepare('SELECT status,body FROM notes WHERE id=1').get()).toEqual({
      status: 'withdrawn',
      body: fields.body,
    })
  })
})
