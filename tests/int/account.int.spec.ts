// @vitest-environment node
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import * as fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readerLibrary } from '@/packages/reading/library'
import { GET as live } from '@/app/(frontend)/api/health/live/route'
import { GET as ready } from '@/app/(frontend)/api/health/ready/route'
import { GET as health } from '@/app/(frontend)/api/v1/health/route'
import { GET as me } from '@/app/(frontend)/api/v1/account/me/route'
import { GET as orders } from '@/app/(frontend)/api/orders/route'
import { POST as cancel } from '@/app/(frontend)/api/orders/cancel/route'
import { GET as status } from '@/app/(frontend)/api/knowledge-base-products/orders/status/route'

const { database, viewer, find, buyerReceipt, cancelOrder } = vi.hoisted(() => ({
  database: vi.fn(), viewer: vi.fn(), find: vi.fn(), buyerReceipt: vi.fn(), cancelOrder: vi.fn(),
}))
vi.mock('@/packages/identity/session', () => ({ viewer }))
vi.mock('@/packages/storage/server', () => ({ database, cms: async () => ({ find }) }))
vi.mock('@/packages/payments/orders', () => ({ buyerReceipt, cancelOrder, OrderError: class extends Error {} }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

const site = 'https://reader.example'
const now = Date.parse('2026-12-14T00:00:00.000Z')
const day = (offset: number) => new Date(now + offset * 86_400_000).toISOString()
let db: DatabaseSync
const batch = vi.fn((statements: { sql: string }[]) =>
  statements.map(({ sql }) => ({ success: true, results: db.prepare(sql).all() })),
)

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('OKB_SITE_URL', site)
  db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users(id, disabled);
    CREATE TABLE knowledge_bases(id, creator_id, effective_version_id, sale_status, sale_blocked, restricted, cover);
    CREATE TABLE product_versions(id, base_id, status, title, price30, price365);
    CREATE TABLE notes(id, base_id, status, title, restricted, published_at, withdrawn_at);
    CREATE TABLE orders(id, buyer_id, base_id, status, title, reference);
    CREATE TABLE grants(id, buyer_id, base_id, order_id, starts_at, ends_at, revoked_at, created_at);
    CREATE TABLE reading_history(reader_id, base_id, note_id, opened_at);
    CREATE TABLE audit_events(action);
    CREATE TABLE payment_ledger(refund_status,retry_count,retry_at,refund_busy_until,channel_scope);
    CREATE TABLE email_challenges(id);
    CREATE TABLE email_limits(id);
    CREATE TABLE email_sandbox_users(id);
    CREATE TABLE social_identities(id);
    CREATE TABLE social_flows(id);
    CREATE TABLE creator_terms(id);
    CREATE TABLE order_shares(id);
    CREATE TABLE revenue_entries(id);
    CREATE TABLE creator_settlements(id);
    CREATE TABLE reconciliation_runs(id,provider);
    CREATE TABLE reconciliation_items(id);
    CREATE TABLE reconciliation_reviews(id);
    CREATE TABLE order_support(id);
    CREATE TABLE support_replies(id);
    CREATE TABLE payment_events(event_id);
    INSERT INTO users VALUES(5, 0);
    INSERT INTO knowledge_bases VALUES(1, 5, 10, 'active', 0, 0, null), (2, 5, 20, 'active', 0, 0, null);
    ALTER TABLE notes ADD COLUMN section_id INTEGER;
    CREATE TABLE kb_sections(id INTEGER PRIMARY KEY,base_id INTEGER,title TEXT,position INTEGER);
    ALTER TABLE knowledge_bases ADD COLUMN archived_at TEXT;
    INSERT INTO product_versions VALUES(10, 1, 'approved', '第一册', 990, 0), (20, 2, 'approved', '第二册', 100, 1200);
  `)
  database.mockResolvedValue({
    batch,
    prepare: (sql: string) => ({
      sql,
      bind: (...values: SQLInputValue[]) => ({ all: () => ({ results: db.prepare(sql).all(...values) }) }),
    }),
  })
})

afterEach(() => {
  db.close()
  vi.unstubAllEnvs()
})

function grant(id: number, base: number, start: number, end: number, buyer = 7) {
  db.prepare("INSERT INTO orders VALUES(?, ?, ?, 'paid', '购买时的标题', ?)").run(id, buyer, base, `ref-${id}`)
  db.prepare('INSERT INTO grants VALUES(?, ?, ?, ?, ?, ?, null, ?)')
    .run(id, buyer, base, id, day(start), day(end), day(start))
}

describe('reader library', () => {
  it('limits the shelf and reading history to this buyer, resuming an eligible note before expiring books', async () => {
    grant(1, 1, -12, 2)
    grant(2, 2, -20, 10)
    db.exec(`INSERT INTO notes(id,base_id,status,title,restricted,published_at,withdrawn_at) VALUES(80, 2, 'published', '上次阅读', 0, '${day(-7)}', null),
      (81, 2, 'published', '新笔记', 0, '${day(-1)}', null),
      (82, 2, 'published', '受限笔记', 1, '${day(-1)}', null);
      INSERT INTO reading_history VALUES(7, 2, 80, '${day(-3)}'), (8, 2, 81, '${day(0)}');`)
    expect(await readerLibrary(8, now)).toEqual([])
    const shelf = await readerLibrary(7, now)
    expect(shelf).toHaveLength(2)
    expect(shelf[0]).toMatchObject({ baseId: 2, updates: 1, recent: { id: 80, title: '上次阅读' } })
    expect(shelf[1]).toMatchObject({ state: 'expiring', terms: [{ days: 30, amount: 990 }] })
    db.exec('UPDATE notes SET restricted = 1 WHERE id = 80')
    expect((await readerLibrary(7, now))[1].recent).toBeNull()
  })

  it('joins adjacent paid renewals but stops at gaps, revocations and refunds', async () => {
    grant(1, 1, -29, 1)
    grant(2, 1, 1, 31)
    grant(3, 1, 33, 63)
    expect(await readerLibrary(7, now)).toMatchObject([{
      state: 'active', endsAt: day(31), terms: [], queued: [{ start: day(33), end: day(63) }],
    }])
    db.exec("UPDATE orders SET status = 'refunded' WHERE id = 2")
    expect((await readerLibrary(7, now))[0].endsAt).toBe(day(1))
    db.prepare('UPDATE grants SET revoked_at = ? WHERE id = 1').run(day(0))
    expect((await readerLibrary(7, now))[0]).toMatchObject({ state: 'scheduled', readable: false })
    db.exec("UPDATE orders SET status = 'refunded'")
    expect((await readerLibrary(7, now))[0]).toMatchObject({ state: 'revoked', readable: false })
  })

  it('uses a half-open grant period, preserves stopped access, and suppresses restricted delivery', async () => {
    grant(1, 1, -30, 0)
    expect((await readerLibrary(7, now))[0]).toMatchObject({ state: 'expired', readable: false, terms: [{ days: 30 }] })
    db.exec("UPDATE knowledge_bases SET sale_status = 'stopped'")
    expect((await readerLibrary(7, now - 1))[0]).toMatchObject({ readable: true, terms: [] })
    db.exec('UPDATE knowledge_bases SET restricted = 1')
    expect((await readerLibrary(7, now - 1))[0]).toMatchObject({ state: 'restricted', readable: false, terms: [] })
  })
})

describe('account APIs', () => {
  it('checks both schema probes in one batch on an empty database', async () => {
    db.exec('DELETE FROM users; DELETE FROM knowledge_bases; DELETE FROM product_versions')
    const response = await ready()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ready' })
    expect(batch).toHaveBeenCalledTimes(1)
    const [probes] = batch.mock.calls[0]
    expect(probes).toHaveLength(2)
    for (const { sql } of probes) expect(sql).toMatch(/^SELECT [\s\S]+ LIMIT 0$/)
  })

  it('fails closed when the binding is unavailable or a probe result is missing or unsuccessful', async () => {
    database.mockRejectedValueOnce(new Error('missing binding'))
    expect((await ready()).status).toBe(503)
    const ok = { success: true, results: [] }
    batch.mockReturnValueOnce([ok])
    expect((await ready()).status).toBe(503)
    batch.mockReturnValueOnce([ok, { success: false, results: [] }])
    expect((await ready()).status).toBe(503)
  })

  it('returns only public health fields even if the domain migration is missing', async () => {
    expect(await live().json()).toEqual({ status: 'alive' })
    expect(database).not.toHaveBeenCalled()
    expect(await (await ready()).json()).toEqual({ status: 'ready' })
    db.exec('DROP TABLE kb_sections')
    expect((await ready()).status).toBe(503)
    db.exec('CREATE TABLE kb_sections(position); ALTER TABLE reconciliation_runs DROP COLUMN provider')
    expect((await ready()).status).toBe(503)
    db.exec('ALTER TABLE reconciliation_runs ADD COLUMN provider; ALTER TABLE payment_ledger DROP COLUMN channel_scope')
    expect((await ready()).status).toBe(503)
    db.exec('DROP TABLE payment_ledger')
    expect((await ready()).status).toBe(503)
    db.exec('CREATE TABLE payment_ledger(refund_status,retry_count,retry_at,refund_busy_until,channel_scope); DROP TABLE revenue_entries')
    expect((await ready()).status).toBe(503)
    db.exec('CREATE TABLE revenue_entries(id); DROP TABLE grants')
    const response = await ready()
    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ status: 'not_ready' })
    const versioned = await health(new Request(site, { headers: { 'x-request-id': 'probe-1' } }))
    expect(versioned.status).toBe(503)
    expect(await versioned.json()).toEqual({
      data: null, error: { code: 'SERVICE_UNAVAILABLE', message: 'Service is not ready' }, meta: { requestId: 'probe-1' },
    })
  })

  it('requires an enabled viewer and omits contact and session fields', async () => {
    const request = new Request(site)
    expect((await orders(request)).status).toBe(401)
    viewer.mockResolvedValue({ disabled: true, id: 7 })
    expect((await me(request)).status).toBe(401)
    viewer.mockResolvedValue({ id: 7, role: 'reader', phone: 'hidden', email: 'hidden', sessions: ['hidden'] })
    const response = await me(request)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(await response.json()).toHaveProperty('data', { user: { id: 7, role: 'reader' } })
  })

  it('scopes order pagination to the viewer and disables payment on a replaced version', async () => {
    viewer.mockResolvedValue({ id: 7 })
    expect((await orders(new Request(`${site}?page=1.5`))).status).toBe(400)
    find.mockResolvedValueOnce({ docs: [{
      id: 5, buyer: 7, base: 1, version: 9, status: 'pending', reference: 'ref-5', amount: 1200,
    }], totalDocs: 1 }).mockResolvedValueOnce({ docs: [{ id: 1, effectiveVersion: 10 }] })
    const response = await orders(new Request(`${site}?buyer=8`))
    expect(find.mock.calls[0][0]).toMatchObject({ where: { buyer: { equals: 7 } }, limit: 20, page: 1 })
    const data = await response.json()
    expect(data).toMatchObject({
      orders: [{ orderNumber: 'ref-5', amount: 12, status: 'PENDING', canContinuePay: false }],
    })
    expect(data).not.toHaveProperty('orders.0.buyer')
    expect(data).not.toHaveProperty('orders.0.version')
  })

  it('[H1] only a complete live grant can send a paid buyer to reading', async () => {
    await fc.assert(fc.asyncProperty(
      fc.integer({ min: 1, max: 1_000_000 }),
      fc.constantFrom('order_number', 'reference', 'order', 'orderNumber'),
      fc.uuid(),
      fc.integer({ min: 1, max: 365 }),
      async (baseId, key, reference, days) => {
        const request = new Request(`${site}?${key}=${reference}`)
        const startsAt = new Date(Date.now() - 366 * 86_400_000).toISOString()
        const future = new Date(Date.now() + days * 86_400_000).toISOString()
        const expired = new Date(Date.now() - days * 86_400_000).toISOString()
        for (const provider of ['airwallex', 'stripe', 'sandbox']) {
          const receipt = { status: 'paid', provider, baseId }
          for (const grant of [
            { startsAt: null, endsAt: future },
            { startsAt, endsAt: null },
            { startsAt: null, endsAt: null },
          ]) {
            buyerReceipt.mockResolvedValue({ ...receipt, ...grant })
            const response = await status(request)
            if (provider === 'sandbox') {
              expect(await response.json()).toEqual({ status: 'completed', returnTo: '/orders/lookup' })
            } else {
              expect(response.status).toBe(503)
              expect(await response.json()).not.toHaveProperty('returnTo')
            }
          }
          for (const endsAt of [expired, future]) {
            buyerReceipt.mockResolvedValue({ ...receipt, startsAt, endsAt })
            expect(await (await status(request)).json()).toEqual({
              status: 'completed', returnTo: endsAt === future ? `/kb-profile/${baseId}` : '/orders/lookup',
            })
          }
          expect(buyerReceipt).toHaveBeenLastCalledWith(reference)
        }
      },
    ), { numRuns: 16 })
  })

  it('requires same-origin cancellation and delegates both APIs to commerce ownership checks', async () => {
    const post = (origin: string) => new Request(`${site}/api/orders/cancel`, {
      method: 'POST', headers: { origin }, body: JSON.stringify({ orderNumber: 'ref-5' }),
    })
    const request = new Request(`${site}?order_number=ref-5`)
    const missingOrigin = post(site)
    missingOrigin.headers.delete('origin')
    expect((await cancel(missingOrigin)).status).toBe(403)
    expect((await cancel(post('https://other.example'))).status).toBe(403)
    for (const body of ['null', '{', '[]', '{"orderNumber":7}', '{"orderNumber":"ref-5","buyer":8}']) {
      const malformed = new Request(`${site}/api/orders/cancel`, { method: 'POST', headers: { origin: site }, body })
      expect((await cancel(malformed)).status).toBe(400)
    }
    expect(buyerReceipt).not.toHaveBeenCalled()
    expect((await cancel(post(site))).status).toBe(401)
    expect((await status(request)).status).toBe(401)
    expect(cancelOrder).not.toHaveBeenCalled()
    buyerReceipt.mockResolvedValue({ status: 'pending', title: 'private' })
    expect(await (await status(request)).json()).toEqual({ status: 'pending' })
    expect(await (await cancel(post(site))).json()).toEqual({ success: true, status: 'CANCELED' })
    expect(cancelOrder).toHaveBeenCalledWith('ref-5')
    const missingGrant = { status: 'paid', baseId: 1, startsAt: day(-30), endsAt: null }
    for (const provider of ['airwallex', 'stripe']) {
      buyerReceipt.mockResolvedValue({ ...missingGrant, provider })
      expect((await status(request)).status).toBe(503)
    }
    buyerReceipt.mockResolvedValue({ ...missingGrant, provider: 'sandbox' })
    expect(await (await status(request)).json()).toEqual({ status: 'completed', returnTo: '/orders/lookup' })
  })
})
