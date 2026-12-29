import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { renderToStaticMarkup } from 'react-dom/server'
import SupportQueue from '@/app/(frontend)/admin/support/page'
import SupportPage from '@/app/(frontend)/support/page'
import { adminRequest } from '@/packages/operations/http'
import { adminSupport, parseSupportTarget, readerSupport, replyToSupport, submitSupport } from '@/packages/operations/support'
import { up as site } from '@/migrations/20261214_101500_site_apis'
import { up } from '@/migrations/20261217_040000_support'

let db: D1Database
let dispose: () => Promise<void>
const reader = { id: 1, collection: 'users', role: 'reader' }
const admin = { ...reader, id: 3, role: 'admin' }
let user: typeof reader | null
const queue = { page: 1, q: '', view: 'all' }
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: String.raw }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ cookie: 'test' }) }))
vi.mock('@/packages/storage/server', () => ({ database: async () => db, cms: async () => ({ auth: async () => ({ user }) }) }))

function form(values: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(values)) data.set(key, value)
  return data
}
const request = { order: 'A-1', reason: 'SERVICE', description: '订阅未生效' }
const report = { note: '7', reason: 'COPYRIGHT', description: '内容未经授权' }
const reply = { kind: 'order', expected: 'PENDING', command: 'REVIEWED', reason: '正在核对' }
const execute = (statements: string[]) => db.batch(statements.map((statement) => db.prepare(statement)))

beforeAll(async () => {
  const proxy = await getPlatformProxy<{ D1: D1Database }>({ persist: false, remoteBindings: false })
  db = proxy.env.D1
  dispose = proxy.dispose
  await execute([
    'CREATE TABLE users (id INTEGER PRIMARY KEY, role, disabled DEFAULT 0, username)',
    `INSERT INTO users (id, role) VALUES (1, 'reader'), (2, 'reader'), (3, 'admin'), (4, 'creator')`,
    'CREATE TABLE orders (id INTEGER PRIMARY KEY, buyer_id, reference, title, status)',
    `INSERT INTO orders VALUES (5, 1, 'A-1', '我的书', 'paid'), (6, 2, 'B-2', '他人的书', 'paid')`,
    'CREATE TABLE knowledge_bases (id INTEGER PRIMARY KEY, creator_id, title, price30, price365, effective_version_id, sale_status, restricted, sale_blocked)',
    `INSERT INTO knowledge_bases VALUES (1, 4, '知识库', 1, 2, 1, 'active', 0, 0)`,
    'ALTER TABLE knowledge_bases ADD COLUMN archived_at TEXT',
    'CREATE TABLE notes (id INTEGER PRIMARY KEY, base_id, title, summary, audience, status, restricted DEFAULT 0, published_at, withdrawn_at, updated_at)',
    `INSERT INTO notes (id, base_id, title, audience, status, updated_at) VALUES
      (7, 1, '公开笔记', 'public', 'published', 'today'), (8, 1, '私密草稿', 'public', 'draft', 'today')`,
    'CREATE TABLE audit_events (id INTEGER PRIMARY KEY, actor_id, action, target, reason)',
  ])
  const args = { db: { run: (sql: string) => db.prepare(sql).run() } } as unknown as Parameters<typeof up>[0]
  await site(args)
  await up(args)
}, 30000)

beforeEach(async () => {
  user = reader
  await execute(['DROP TRIGGER IF EXISTS fail_audit', 'DELETE FROM support_replies', 'DELETE FROM reports',
    'DELETE FROM order_support', 'DELETE FROM audit_events', 'UPDATE users SET disabled = 0',
    'UPDATE notes SET restricted = 0', 'UPDATE orders SET buyer_id = 1 WHERE id = 5'])
})
afterAll(async () => { await dispose?.() })

describe('售后与举报', () => {
  it('requires login and an active administrator for the queue and decisions', async () => {
    user = null
    await expect(readerSupport(undefined, 1)).rejects.toThrow('NEXT_REDIRECT')
    await expect(submitSupport(form(request))).rejects.toThrow('NEXT_REDIRECT')
    user = reader
    await expect(adminSupport(queue)).rejects.toThrow('NEXT_REDIRECT')
    await expect(replyToSupport(form(reply))).rejects.toThrow('NEXT_REDIRECT')
    await execute(['UPDATE users SET disabled = 1 WHERE id = 1'])
    expect(await submitSupport(form(request))).toBe('unchanged')
    expect(await db.prepare('SELECT * FROM audit_events').first()).toBeNull()
  })

  it('shows the same response for missing and unowned orders and never exposes another reader’s records', async () => {
    expect(await submitSupport(form({ ...request, reporter_id: '2' }))).toBe('submitted')
    user = { ...reader, id: 2 }
    for (const order of ['A-1', 'missing']) {
      const html = renderToStaticMarkup(await SupportPage({ searchParams: Promise.resolve({ order }) }))
      expect(html).toContain('Couldn’t submit')
      expect(html).not.toMatch(/我的书|A-1|订阅未生效/)
      expect(await submitSupport(form({ ...request, order, buyer_id: '1' }))).toBe('unavailable')
    }
    await execute(['UPDATE orders SET buyer_id = 2 WHERE id = 5'])
    expect((await readerSupport(undefined, 1)).history.docs).toEqual([])
    user = reader
    expect((await readerSupport(undefined, 1)).history.docs).toEqual([])
  })

  it('validates target, reason and description, and blocks hidden or restricted notes', async () => {
    expect(parseSupportTarget({ note: ['7', '8'] })).toBeUndefined()
    const invalid: Record<string, string>[] = [{ note: '7' }, { reason: 'SPAM' }, { description: '  ' }, { description: '字'.repeat(501) }]
    for (const patch of invalid) {
      expect(await submitSupport(form({ ...request, ...patch }))).toBe('invalid')
    }
    expect(await submitSupport(form({ ...report, note: '8' }))).toBe('unavailable')
    await execute(['UPDATE notes SET restricted = 1'])
    expect(await submitSupport(form(report))).toBe('unavailable')
    expect((await readerSupport({ note: '7' }, 1)).item).toBeNull()
    expect(await db.prepare('SELECT * FROM audit_events').first()).toBeNull()
  })

  it('accepts a separate appeal, records both replies and rejects duplicate or stale actions without refunds', async () => {
    expect(await submitSupport(form(request))).toBe('submitted')
    expect(await submitSupport(form(request))).toBe('unchanged')
    expect(await submitSupport(form({ ...request, reason: 'APPEAL' }))).toBe('submitted')
    user = admin
    const items = await adminSupport({ ...queue, q: 'A-1', view: 'PENDING' })
    expect(items.totalDocs).toBe(2)
    const id = items.docs.find((row) => row.reason === 'SERVICE')!.id
    expect(await replyToSupport(form({ ...reply, id, reason: ' ' }))).toBe('invalid')
    expect(await replyToSupport(form({ ...reply, id }))).toBe('saved')
    expect(await replyToSupport(form({ ...reply, id, command: 'DISMISSED' }))).toBe('failed')
    const done = { ...reply, id, command: 'RESOLVED', expected: 'REVIEWED', reason: '请核对订阅期限' }
    expect(await replyToSupport(form(done))).toBe('saved')
    expect(await replyToSupport(form(done))).toBe('failed')
    expect((await adminSupport({ ...queue, q: id, view: 'RESOLVED' })).totalDocs).toBe(1)
    user = reader
    const { history } = await readerSupport(undefined, 1)
    expect(history.docs.find((row) => row.id === id)).toMatchObject({ status: 'RESOLVED', replies: [
      { status: 'REVIEWED', text: reply.reason }, { status: 'RESOLVED', text: done.reason },
    ] })
    expect(await db.prepare('SELECT status FROM orders WHERE id = 5').first('status')).toBe('paid')
    expect((await db.prepare('SELECT actor_id, action FROM audit_events ORDER BY id').all()).results).toEqual([
      { actor_id: 1, action: 'order_support.create' }, { actor_id: 1, action: 'order_support.create' },
      { actor_id: 3, action: 'order_support.reviewed' }, { actor_id: 3, action: 'order_support.resolved' },
    ])
  })

  it('keeps internal review notes private while using the same report and status', async ({ onTestFinished }) => {
    expect(await submitSupport(form(report))).toBe('submitted')
    expect(await submitSupport(form(report))).toBe('unchanged')
    user = admin
    const { id } = (await adminSupport({ ...queue, q: '7' })).docs[0]
    const origin = 'https://example.test'
    vi.stubEnv('OKB_SITE_URL', origin)
    onTestFinished(() => { vi.unstubAllEnvs() })
    const result = await adminRequest(new Request(origin, {
      method: 'PATCH', headers: { origin },
      body: JSON.stringify({ id, status: 'REVIEWED', reviewNote: '仅内部可见' }),
    }), 'reports')
    expect(result.status).toBe(200)
    const feedback = { ...reply, kind: 'note', id, command: 'DISMISSED', expected: 'REVIEWED', reason: '现有材料不足' }
    expect(await replyToSupport(form(feedback))).toBe('saved')
    expect(await db.prepare('SELECT status, review_note FROM reports').first()).toEqual({
      status: 'DISMISSED', review_note: '仅内部可见',
    })
    user = reader
    const data = (await readerSupport(undefined, 1)).history.docs
    expect(data[0]).toMatchObject({ status: 'DISMISSED', replies: [{ text: '现有材料不足' }] })
    expect(JSON.stringify(data)).not.toMatch(/仅内部可见|review_note|reporter|reviewed_by/)
    user = { ...reader, id: 2 }
    expect((await readerSupport(undefined, 1)).history.totalDocs).toBe(0)
    expect(await submitSupport(form(report))).toBe('submitted')
  })

  it('renders the selected target, public feedback and paginated history in both workspaces', async () => {
    const orderPage = renderToStaticMarkup(await SupportPage({ searchParams: Promise.resolve({ order: request.order }) }))
    expect(orderPage).toContain('Order appeal')
    expect(orderPage).toContain('Submit request')
    const reportPage = renderToStaticMarkup(await SupportPage({ searchParams: Promise.resolve({ note: report.note }) }))
    expect(reportPage).toContain('公开笔记')
    expect(reportPage).toContain('Submit report')
    await submitSupport(form(report))
    user = admin
    const html = renderToStaticMarkup(await SupportQueue({ searchParams: Promise.resolve({}) }))
    expect(html).toContain('给读者的回复（必填）')
    expect(html).toContain('处理并回复')
    const { id } = (await adminSupport(queue)).docs[0]
    expect(await replyToSupport(form({ ...reply, kind: 'note', id }))).toBe('saved')
    await execute([`INSERT INTO reports (id, reporter_id, target_type, target_id, reason, created_at)
      SELECT 'old-' || value, 1, 'KNOWLEDGE_NOTE', value, 'OTHER', '2020-01-01T00:00:00Z'
        FROM json_each('[1,2,3,4,5,6,7,8,9,10,11,12]')`])
    const next = await adminSupport({ ...queue, page: 2 })
    expect(next.totalPages).toBe(2)
    expect(next.docs).toHaveLength(1)
    user = reader
    const history = renderToStaticMarkup(await SupportPage({ searchParams: Promise.resolve({}) }))
    expect(history).toContain('In progress')
    expect(history).toContain(reply.reason)
    expect(history).toContain('Next')
    expect(history).not.toContain('处理并回复')
  })

  it('rolls back the decision and reply on audit failure and checks the current administrator in D1', async () => {
    expect(await submitSupport(form(request))).toBe('submitted')
    user = admin
    const id = (await adminSupport(queue)).docs[0].id
    await execute(['UPDATE users SET disabled = 1 WHERE id = 3'])
    expect(await replyToSupport(form({ ...reply, id }))).toBe('failed')
    await execute(['UPDATE users SET disabled = 0',
      `CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END`])
    await expect(replyToSupport(form({ ...reply, id }))).rejects.toThrow()
    expect((await adminSupport(queue)).docs[0]).toMatchObject({ status: 'PENDING', replies: [] })
    user = reader
    await expect(submitSupport(form(report))).rejects.toThrow()
    expect(await db.prepare('SELECT * FROM reports').first()).toBeNull()
  })
})
