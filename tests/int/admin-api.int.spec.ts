// @vitest-environment node
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { GET as users } from '@/app/api/admin/users/route'
import { GET as bases } from '@/app/api/admin/kbs/route'
import { GET as orders } from '@/app/api/admin/orders/route'
import { POST as refund } from '@/app/api/admin/product-orders/refund/route'
import * as categories from '@/app/api/admin/categories/route'
import * as reports from '@/app/api/admin/reports/route'

const { viewer, database, refundOrder } = vi.hoisted(() => ({
  viewer: vi.fn(), database: vi.fn(), refundOrder: vi.fn(),
}))
vi.mock('@/packages/identity/session', () => ({ viewer }))
vi.mock('@/packages/storage/server', () => ({ database }))
vi.mock('@/packages/payments/orders', () => ({ refundOrder, sandboxEnabled: () => true, OrderError: class extends Error {} }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

const origin = 'https://example.test'
const reportId = 'b4f044cf-352e-4fd2-aea7-751ec73121be'
let db: DatabaseSync

function write(method: string, data: unknown, source = origin) {
  return new Request(origin, { method, headers: { origin: source, 'content-type': 'application/json' }, body: JSON.stringify(data) })
}

function post(body: unknown, source = origin) {
  return refund(new Request(`${origin}/api/admin/product-orders/refund`, {
    method: 'POST', headers: { origin: source, 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('OKB_SITE_URL', origin)
  viewer.mockResolvedValue({ id: 1, role: 'admin' })
  db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users(id, username, display_name, role, created_at, disabled, creator_requested, email, phone, hash);
    INSERT INTO users VALUES (1, 'admin', '管理员', 'admin', '', 0, 0, 'private', 'private', 'private'),
      (2, 'writer', '作者', 'reader', '', 0, 1, 'private', 'private', 'private'),
      (3, NULL, NULL, 'reader', '', 1, 0, 'deleted-x@deleted.openknowbase.invalid', NULL, 'private');
    CREATE TABLE knowledge_bases(id, creator_id, title, description, category, cover, created_at, sale_status,
      sale_blocked, restricted, effective_version_id, price30, price365, draft);
    INSERT INTO knowledge_bases VALUES (4, 2, '书摘', '简介', '文学', NULL, '', 'stopped', 1, 0, 3, 1234, 0, 'private');
    ALTER TABLE knowledge_bases ADD COLUMN archived_at TEXT;
    CREATE TABLE notes(id, base_id, status, body, title, restricted DEFAULT 0, withdrawn_at, updated_at);
    INSERT INTO notes(id, base_id, status, body, title) VALUES (1, 4, 'published', 'private', '原文'), (2, 4, 'draft', 'private', '草稿');
    CREATE TABLE categories(id TEXT PRIMARY KEY, name TEXT COLLATE NOCASE UNIQUE, slug TEXT UNIQUE,
      description, icon, color, is_active, sort_order, created_at, updated_at);
    CREATE TABLE reports(id TEXT PRIMARY KEY, reporter_id, target_type, target_id, reason, description,
      status, reviewed_by, reviewed_at, review_note, created_at, updated_at);
    INSERT INTO reports(id, reporter_id, target_type, target_id, reason, description, status)
      VALUES ('${reportId}', 2, 'KNOWLEDGE_NOTE', 1, 'COPYRIGHT', '书摘', 'PENDING');
    CREATE TABLE audit_events(actor_id, action, target, reason);
    CREATE TABLE orders(id, buyer_id, base_id, reference, title, term_days, amount, provider, paid_at, created_at, updated_at, status);
    INSERT INTO orders VALUES (1, 2, 4, 'A-1', '书摘', 30, 1234, 'sandbox', 'paid', '', '', 'paid'),
      (2, 2, 4, 'A-2', '书摘', 30, 100, 'sandbox', 'paid', '', '', 'refunded');
    CREATE TABLE grants(order_id, buyer_id, base_id, revoked_at);
    INSERT INTO grants VALUES (1, 2, 4, NULL);
  `)
  type Statement = { sql: string; bindings?: SQLInputValue[] }
  database.mockResolvedValue({
    prepare: (sql: string) => ({
      sql, bind: (...bindings: SQLInputValue[]) => ({ sql, bindings }), all: () => ({ results: db.prepare(sql).all() }),
    }),
    batch: (queries: Statement[]) => queries.map(({ sql, bindings = [] }) => {
      const statement = db.prepare(sql)
      return sql.startsWith('SELECT') ? { results: statement.all(...bindings) } : { meta: statement.run(...bindings) }
    }),
  })
})

afterEach(() => {
  db.close()
  vi.unstubAllEnvs()
})

describe('legacy admin endpoints', () => {
  it('checks the active administrator before touching private records', async () => {
    for (const get of [users, bases, orders, categories.GET, reports.GET]) {
      viewer.mockResolvedValueOnce(null).mockResolvedValueOnce({ role: 'creator' })
      expect((await get(new Request(origin))).status).toBe(401)
      expect((await get(new Request(origin))).status).toBe(403)
    }
    viewer.mockResolvedValueOnce({ role: 'admin', disabled: true })
    expect((await post({ orderNumber: 'A-1', reason: '核对' })).status).toBe(403)
    expect(database).not.toHaveBeenCalled()
    expect(refundOrder).not.toHaveBeenCalled()
  })

  it('filters users without exposing contact data, credentials or deleted accounts', async () => {
    const result = await users(new Request(`${origin}?creator=pending&search=作者&pageSize=1`))
    const data = await result.json()
    expect(data).toMatchObject({
      users: [{ username: 'writer', creator_status: 'PENDING', kb_count: 1 }],
      pagination: { total: 1, pageSize: 1 }, stats: { totalUsers: 2, pendingCreators: 1 },
    })
    expect(JSON.stringify(data)).not.toContain('private')
    expect(result.headers.get('cache-control')).toContain('no-store')
  })

  it('counts published notes without returning note bodies or draft data', async () => {
    const result = await bases(new Request(`${origin}?status=PUBLISHED&category=文学`))
    const data = await result.json()
    expect(data).toMatchObject({ knowledgeBases: [{ note_count: 1, sale_blocked: true }], categories: ['文学'] })
    expect(JSON.stringify(data)).not.toContain('private')
  })

  it('maps confirmed order amounts to CNY and keeps totals independent of the filter', async () => {
    const result = await orders(new Request(`${origin}?status=PAID&q=A-1`))
    expect(await result.json()).toMatchObject({
      orders: [{ amount: 12.34, canRefund: true, orderNumber: 'A-1' }], pagination: { total: 1 },
      stats: { totalOrders: 2, totalRevenueByCurrency: { CNY: 13.34 }, netRevenueByCurrency: { CNY: 12.34 } },
    })
    expect((await orders(new Request(`${origin}?limit=0`))).status).toBe(400)
    expect((await orders(new Request(`${origin}?status=UNKNOWN`))).status).toBe(400)
  })

  it('requires the configured origin and a reason before delegating the refund', async () => {
    const body = { orderNumber: 'A-1', reason: '  核对  ' }
    expect((await post(body, 'https://other.example.test')).status).toBe(403)
    expect((await post({ ...body, reason: ' ' })).status).toBe(400)
    expect((await post({ ...body, amount: 999 })).status).toBe(400)
    expect(await (await post(body)).json()).toMatchObject({ status: 'accepted', orderNumber: 'A-1' })
    expect(refundOrder.mock.calls).toEqual([['A-1', '核对']])
  })

  it('keeps version categories intact and audits metadata changes, including a reorder', async () => {
    const data = { name: '文学', slug: '文学', reason: '维护目录', icon: '书' }
    expect((await categories.POST(write('POST', data, 'https://other.test'))).status).toBe(403)
    expect((await categories.POST(write('POST', { ...data, slug: 'Bad Slug' }))).status).toBe(400)
    const created = await categories.POST(write('POST', data))
    expect(created.status).toBe(201)
    const { category: { id } } = z.object({ category: z.object({ id: z.uuid() }) }).parse(await created.json())
    expect((await categories.POST(write('POST', data))).status).toBe(409)
    expect((await categories.PATCH(write('PATCH', { id, isActive: false }))).status).toBe(400)
    expect((await categories.PATCH(write('PATCH', { id, sortOrder: 8 }))).status).toBe(200)
    expect((await categories.PATCH(write('PATCH', { id, name: '散文', reason: '更名' }))).status).toBe(409)
    expect((await categories.DELETE(write('DELETE', { id, reason: '删除' }))).status).toBe(409)
    expect(await (await categories.GET(new Request(origin))).json()).toMatchObject({
      categories: [{ id, name: '文学', kbCount: 1, isActive: true, sortOrder: 8, icon: '书' }],
    })
    expect(db.prepare('SELECT action FROM audit_events').all()).toEqual([
      { action: 'admin.category.create' }, { action: 'admin.category.update' },
    ])
  })

  it('filters reports without returning note text and restricts takedown to valid notes', async () => {
    const response = await reports.GET(new Request(`${origin}?status=PENDING&severity=low&pageSize=2`))
    const data = await response.json()
    expect(data).toMatchObject({
      reports: [{ id: reportId, target: { exists: true, preview: '原文' } }], stats: { totalPending: 1 }, pagination: { total: 1 },
    })
    expect(JSON.stringify(data)).not.toContain('private')
    const decision = { id: reportId, status: 'RESOLVED', takedown: true }
    expect((await reports.PATCH(write('PATCH', decision))).status).toBe(400)
    db.exec("UPDATE reports SET target_type = 'USER'")
    expect((await reports.PATCH(write('PATCH', { ...decision, reviewNote: '已核实' }))).status).toBe(409)
    expect(db.prepare('SELECT status FROM notes WHERE id = 1').get()).toEqual({ status: 'published' })
  })

  it('withdraws a reported note once without blocking existing grants or replacing a final decision', async () => {
    const decision = { id: reportId, status: 'RESOLVED', takedown: true, reviewNote: '版权争议已核实' }
    expect((await reports.PATCH(write('PATCH', decision))).status).toBe(200)
    expect((await reports.PATCH(write('PATCH', decision))).status).toBe(200)
    expect((await reports.PATCH(write('PATCH', { id: reportId, status: 'DISMISSED' }))).status).toBe(409)
    expect(db.prepare('SELECT status, restricted, withdrawn_at FROM notes WHERE id = 1').get())
      .toMatchObject({ status: 'withdrawn', restricted: 0, withdrawn_at: expect.any(String) })
    expect(db.prepare('SELECT revoked_at FROM grants').get()).toEqual({ revoked_at: null })
    expect(db.prepare('SELECT action FROM audit_events').all()).toEqual([
      { action: 'note.withdrawn' }, { action: 'report.resolved' },
    ])
  })
})
