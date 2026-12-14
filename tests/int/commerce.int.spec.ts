import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { POST } from '@/app/(frontend)/api/knowledge-base-products/checkout/route'
import {
  buyerReceipt,
  cancelOrder,
  checkoutOffer,
  confirmSandboxOrder,
  createOrder,
  refundOrder,
} from '@/lib/commerce'
import { guestGrant, provenOrders } from '@/lib/order-proof'

const { viewer, requireRole, resolveGuestBuyer } = vi.hoisted(() => ({
  viewer: vi.fn(), requireRole: vi.fn(), resolveGuestBuyer: vi.fn(),
}))
vi.mock('@/lib/auth', () => ({ viewer, requireRole }))
vi.mock('@/lib/guest', () => ({ resolveGuestBuyer }))
vi.mock('@/lib/cms', () => ({ database: async () => db }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => ({ value: jar.get(name) }),
    getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
    set: (name: string, value: string) => jar.set(name, value),
  }),
}))

let db: D1Database
let dispose: () => Promise<void>
const jar = new Map<string, string>()

function checkout(termDays = 30) {
  return {
    reference: crypto.randomUUID().replaceAll('-', ''), buyerId: 1, baseId: 7,
    versionId: 11, termDays, consent: true,
  }
}

// Use a disposable D1 binding, independent of the developer's persisted preview.
beforeAll(async () => {
  const proxy = await getPlatformProxy<{ D1: D1Database }>({ persist: false, remoteBindings: false })
  dispose = proxy.dispose
  db = proxy.env.D1
  await db.batch([
    `CREATE TABLE users (id INTEGER PRIMARY KEY, role TEXT, phone TEXT, disabled INTEGER DEFAULT 0)`,
    `CREATE TABLE knowledge_bases (id INTEGER PRIMARY KEY, creator_id INTEGER, title TEXT,
      price30 NUMERIC, price365 NUMERIC, effective_version_id INTEGER, sale_status TEXT,
      restricted INTEGER, sale_blocked INTEGER)`,
    `CREATE TABLE product_versions (id INTEGER PRIMARY KEY, base_id INTEGER, title TEXT,
      price30 NUMERIC, price365 NUMERIC, status TEXT)`,
    `CREATE TABLE orders (id INTEGER PRIMARY KEY, reference TEXT UNIQUE, buyer_id INTEGER,
      base_id INTEGER, title TEXT, version_id INTEGER, amount NUMERIC, term_days NUMERIC,
      status TEXT, provider TEXT, paid_at TEXT, updated_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
    `CREATE TABLE grants (id INTEGER PRIMARY KEY, buyer_id INTEGER, base_id INTEGER,
      order_id INTEGER UNIQUE, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
      revoked_at TEXT, created_at TEXT, updated_at TEXT)`,
    `CREATE TABLE audit_events (actor_id INTEGER, action TEXT, target TEXT, reason TEXT)`,
    `INSERT INTO users (id, role) VALUES (1, 'reader'), (2, 'reader'), (3, 'creator'), (4, 'admin')`,
    `UPDATE users SET phone = '+8613900000001' WHERE id = 1`,
    `INSERT INTO product_versions VALUES (11, 7, '已审核', 990, 8800, 'approved'),
      (12, 7, '待审核', 1, 1, 'pending')`,
  ].map((sql) => db.prepare(sql)))
}, 30000)

beforeEach(async () => {
  vi.stubEnv('OKB_LOCAL', '1')
  vi.stubEnv('OKB_SANDBOX', '1')
  vi.stubEnv('OKB_SITE_URL', 'https://preview.example')
  vi.stubEnv('PAYLOAD_SECRET', crypto.randomUUID())
  vi.resetAllMocks()
  jar.clear()
  viewer.mockResolvedValue({ id: 1 })
  requireRole.mockResolvedValue({ id: 4 })
  resolveGuestBuyer.mockResolvedValue(1)
  await db.batch([
    'DELETE FROM grants', 'DELETE FROM orders',
    'DELETE FROM knowledge_bases', 'UPDATE users SET disabled = 0',
    `INSERT INTO knowledge_bases VALUES (7, 3, '草稿', 5, 8, 11, 'active', 0, 0)`,
  ].map((sql) => db.prepare(sql)))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})
afterAll(async () => { await dispose?.() })

describe('sandbox orders', () => {
  it('accepts only authenticated same-origin JSON for the chosen approved version', async () => {
    const submit = (changes = {}, origin = 'https://preview.example', contentType = 'application/json') => {
      const body = { knowledgeBaseId: 7, versionId: 11, termDays: 30, acceptedTerms: true, ...changes }
      return POST(new Request('https://preview.example/api/knowledge-base-products/checkout', {
        method: 'POST', body: JSON.stringify(body),
        headers: { origin, 'content-type': contentType, 'idempotency-key': 'test-checkout' },
      }))
    }
    expect((await submit({}, 'https://other.example')).status).toBe(403)
    expect((await submit({}, undefined, 'text/plain')).status).toBe(415)
    viewer.mockResolvedValueOnce(null)
    expect((await submit()).status).toBe(401)
    expect((await submit({ amount: 1 })).status).toBe(400)
    expect((await submit({ acceptedTerms: false })).status).toBe(400)
    expect((await submit({ provider: 'other' })).status).toBe(400)
    expect((await submit({ versionId: 12 })).status).toBe(409)
    const response = await submit()
    expect(response.status).toBe(201)
    const result = await response.json() as { checkout: { provider: string; orderNumber: string } }
    expect(result.checkout.provider).toBe('sandbox')
    expect(await (await submit()).json()).toEqual(result)
    expect((await submit({ termDays: 365 })).status).toBe(409)
    expect(await buyerReceipt(result.checkout.orderNumber)).toMatchObject({ status: 'pending', amount: 990 })
  })

  it('uses only the effective approved terms and deduplicates repeated form submits', async () => {
    const input = checkout()
    expect(await checkoutOffer(7)).toMatchObject({ title: '已审核', price30: 990 })
    await Promise.all([createOrder(input), createOrder(input)])
    expect(await buyerReceipt(input.reference)).toMatchObject({
      amount: 990, title: '已审核', termDays: 30, status: 'pending', startsAt: null,
    })
    const audit = await db.prepare('SELECT * FROM audit_events WHERE target = ?')
      .bind(`orders:${input.reference}`).all()
    expect(audit.results).toHaveLength(1)
    await expect(createOrder({ ...input, termDays: 365 })).rejects.toThrow()
    await expect(createOrder({ ...checkout(), versionId: 12 })).rejects.toThrow()
    await expect(createOrder({ ...checkout(), buyerId: 2 })).rejects.toThrow()
    await expect(createOrder({ ...checkout(), consent: false })).rejects.toThrow()
    await expect(createOrder(checkout(7))).rejects.toThrow()
    viewer.mockResolvedValue({ id: 3 })
    await expect(createOrder({ ...checkout(), buyerId: 3 })).rejects.toThrow()
  })

  it.each(["sale_status = 'stopped'", 'sale_blocked = 1', 'restricted = 1', 'effective_version_id = 12'])(
    'rejects checkout and stale payment after %s', async (change) => {
      const ref = await createOrder(checkout())
      await db.prepare(`UPDATE knowledge_bases SET ${change}`).run()
      expect(await checkoutOffer(7)).toBeNull()
      await expect(createOrder(checkout())).rejects.toThrow()
      await expect(confirmSandboxOrder(ref)).rejects.toThrow()
      expect(await buyerReceipt(ref)).toMatchObject({ status: 'pending', startsAt: null })
    },
  )

  it('rejects unknown intent, mismatched amount, wrong user and disabled sandbox', async () => {
    const ref = await createOrder(checkout())
    viewer.mockResolvedValue({ id: 2 })
    expect(await buyerReceipt(ref)).toBeNull()
    await expect(confirmSandboxOrder(ref)).rejects.toThrow()
    await expect(cancelOrder(ref)).rejects.toThrow()
    viewer.mockResolvedValue({ id: 1 })
    vi.stubEnv('OKB_SANDBOX', '0')
    await expect(createOrder(checkout())).rejects.toThrow()
    await expect(confirmSandboxOrder(ref)).rejects.toThrow()
    vi.stubEnv('OKB_SANDBOX', '1')
    await db.prepare('UPDATE orders SET amount = 1').run()
    await expect(confirmSandboxOrder(ref)).rejects.toThrow()
    const other = checkout().reference
    await db.prepare(`INSERT INTO orders
      (reference, buyer_id, base_id, version_id, title, amount, term_days, provider, status)
      VALUES (?, 1, 7, 11, '已审核', 990, 30, 'sandbox', 'pending')`).bind(other).run()
    await expect(confirmSandboxOrder(other)).rejects.toThrow()
    expect(await buyerReceipt(ref)).toMatchObject({ status: 'pending', startsAt: null })
  })

  it('serializes retries and concurrent renewals into exactly adjacent fixed periods', async () => {
    const refs = await Promise.all([createOrder(checkout()), createOrder(checkout(365))])
    await Promise.all([...refs, ...refs].map(confirmSandboxOrder))
    const { results } = await db.prepare(`SELECT g.starts_at, g.ends_at, o.term_days FROM grants g
      JOIN orders o ON o.id = g.order_id ORDER BY starts_at`)
      .all<{ starts_at: string; ends_at: string; term_days: number }>()
    expect(results).toHaveLength(2)
    expect(results[0].ends_at).toBe(results[1].starts_at)
    for (const row of results) {
      expect(Date.parse(row.ends_at) - Date.parse(row.starts_at)).toBe(row.term_days * 86400000)
    }
    const confirmations = await db.prepare(`SELECT * FROM audit_events WHERE action = 'order.confirm'
      AND target IN (?, ?)`).bind(...refs.map((ref) => `orders:${ref}`)).all()
    expect(confirmations.results).toHaveLength(2)
    await expect(cancelOrder(refs[0])).rejects.toThrow()
  })

  it('only permits one winner when payment and cancellation race', async () => {
    const ref = await createOrder(checkout())
    const result = await Promise.allSettled([cancelOrder(ref), confirmSandboxOrder(ref)])
    expect(result.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    const receipt = await buyerReceipt(ref)
    expect(receipt?.status).toBe(result[0].status === 'fulfilled' ? 'cancelled' : 'paid')
    expect(Boolean(receipt?.startsAt)).toBe(receipt?.status === 'paid')
    const other = await createOrder(checkout())
    await cancelOrder(other)
    await cancelOrder(other)
    await expect(confirmSandboxOrder(other)).rejects.toThrow()
  })

  it('rolls back the confirmation audit if the grant insert fails', async () => {
    const ref = await createOrder(checkout())
    // Force a unique order_id conflict inside the transaction.
    await db.prepare(`INSERT INTO grants (buyer_id, base_id, order_id, starts_at, ends_at)
      SELECT buyer_id, base_id, id, '2020-01-01T00:00:00.000Z', '2020-01-31T00:00:00.000Z'
      FROM orders WHERE reference = ?`).bind(ref).run()
    await expect(confirmSandboxOrder(ref)).rejects.toThrow()
    expect((await buyerReceipt(ref))?.status).toBe('pending')
    const audit = await db.prepare("SELECT * FROM audit_events WHERE action = 'order.confirm' AND target = ?")
      .bind(`orders:${ref}`).first()
    expect(audit).toBeNull()
  })

  it('revokes only the refunded grant with one admin audit event and no replay', async () => {
    const ref = await createOrder(checkout())
    const renewal = await createOrder(checkout())
    await confirmSandboxOrder(ref)
    await confirmSandboxOrder(renewal)
    await expect(refundOrder(ref, '  ')).rejects.toThrow()
    requireRole.mockResolvedValueOnce({ id: 2 })
    await expect(refundOrder(ref, '退订')).rejects.toThrow()
    await refundOrder(ref, '  重复购买  ')
    await expect(refundOrder(ref, '再次退款')).rejects.toThrow()
    await expect(confirmSandboxOrder(ref)).rejects.toThrow()
    expect(await buyerReceipt(ref)).toMatchObject({ status: 'refunded', startsAt: null })
    expect((await buyerReceipt(renewal))?.startsAt).toBeTruthy()
    const { results } = await db.prepare("SELECT * FROM audit_events WHERE action = 'order.refund' AND target = ?")
      .bind(`orders:${ref}`).all()
    expect(results).toEqual([{ actor_id: 4, action: 'order.refund', target: `orders:${ref}`, reason: '重复购买' }])
    expect(await db.prepare('SELECT revoked_at FROM grants WHERE revoked_at IS NOT NULL').first()).toBeTruthy()
  })

  it('limits guest access to proven orders and rechecks each protected read', async () => {
    const existing = await createOrder(checkout())
    await confirmSandboxOrder(existing)
    viewer.mockResolvedValue(null)
    const input = { ...checkout(), buyerId: null, phone: '13900000001' }
    await expect(createOrder({ ...input, consent: false })).rejects.toThrow()
    expect(resolveGuestBuyer).not.toHaveBeenCalled()
    const ref = await createOrder(input)
    expect(await guestGrant(7)).toBeNull()
    expect(await provenOrders('13900000001')).toMatchObject([{ reference: ref, status: 'pending' }])
    expect(await provenOrders('13900000002')).toEqual([])
    expect(await buyerReceipt(existing)).toBeNull()
    await expect(cancelOrder(existing)).rejects.toThrow()
    await confirmSandboxOrder(ref)
    const proof = Array.from(jar.entries())
    await confirmSandboxOrder(ref)
    expect(Array.from(jar.entries())).toEqual(proof)
    expect(await provenOrders('13900000001')).toMatchObject([{ reference: ref, status: 'paid' }])
    expect(await guestGrant(7)).toMatchObject({ buyer: 1, base: 7 })
    expect(await guestGrant(8)).toBeNull()
    const [name, value] = Array.from(jar.entries())[0]
    jar.set(name, value.replace('read.', 'pay.'))
    expect(await guestGrant(7)).toBeNull()
    expect(await buyerReceipt(ref)).toBeNull()
    jar.set(name, value)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 401 * 86400000)
    expect(await guestGrant(7)).toBeNull()
    clock.mockRestore()
    await db.prepare('UPDATE users SET disabled = 1 WHERE id = 1').run()
    expect(await guestGrant(7)).toBeNull()
    expect(await provenOrders('13900000001')).toEqual([])
    await db.prepare('UPDATE users SET disabled = 0 WHERE id = 1').run()
    await refundOrder(existing, '撤销上一期')
    expect(await guestGrant(7)).toBeNull()
    await refundOrder(ref, '撤销本期')
    expect(await guestGrant(7)).toBeNull()
    expect(await provenOrders('13900000001')).toEqual([])
  })

  it('invalidates the proven renewal immediately even when the earlier order is still active', async () => {
    const earlier = await createOrder(checkout())
    await confirmSandboxOrder(earlier)
    viewer.mockResolvedValue(null)
    const renewal = await createOrder({ ...checkout(), buyerId: null, phone: '13900000001' })
    await confirmSandboxOrder(renewal)
    expect(await guestGrant(7)).toBeTruthy()
    await refundOrder(renewal, '取消续订')
    expect(await guestGrant(7)).toBeNull()
    expect(await buyerReceipt(earlier)).toBeNull()
  })
})
