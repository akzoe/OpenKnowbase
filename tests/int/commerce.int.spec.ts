import { adminQueue, adminTransactions, buyerRefunds } from '@/packages/payments/history'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { legalVersion } from '@/packages/legal/version'
import { readerLibrary } from '@/packages/reading/library'
import { createHmac } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { POST as runJob } from '@/app/api/internal/payments/reconcile/route'
import { up as retries, down as dropRetries } from '@/migrations/20261217_020000_retries'
import { POST as webhook } from '@/app/api/payments/airwallex/webhook/route'
import * as airwallex from '@/packages/airwallex'
import { reconcileOrder, requestRefund, reviewRefund,
  startCheckout, syncBuyerPayment } from '@/packages/payments/process'
import { up as addScope } from '@/migrations/20261218_030000_airwallex'
import { up as changeChannel } from '@/migrations/20261218_040000_channel'
import { up } from '@/migrations/20261216_160000_transactions'
import { getPlatformProxy } from 'wrangler'
import { POST } from '@/app/(frontend)/api/knowledge-base-products/checkout/route'
import {
  buyerReceipt,
  cancelOrder,
  checkoutOffer,
  confirmSandboxOrder,
  createOrder,
  refundOrder,
} from '@/packages/payments/orders'
import { guestGrant, provenOrders } from '@/packages/guest-orders/proof'

const { viewer, requireRole, resolveGuestBuyer } = vi.hoisted(() => ({
  viewer: vi.fn(), requireRole: vi.fn(), resolveGuestBuyer: vi.fn(),
}))
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: String.raw }))
vi.mock('@/packages/identity/session', () => ({ viewer, requireRole }))
vi.mock('@/packages/guest-orders/buyer', () => ({ resolveGuestBuyer }))
vi.mock('@/packages/storage/server', () => ({ database: async () => db }))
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
    `CREATE TABLE creator_terms (id INTEGER PRIMARY KEY, creator_id INTEGER, share_bps INTEGER DEFAULT 7500)`,
    `INSERT INTO creator_terms (creator_id) VALUES (3)`,
    `CREATE TABLE knowledge_bases (id INTEGER PRIMARY KEY, creator_id INTEGER, title TEXT,
      price30 NUMERIC, price365 NUMERIC, effective_version_id INTEGER, sale_status TEXT,
      restricted INTEGER, sale_blocked INTEGER, cover TEXT)`,
    `CREATE TABLE notes (id INTEGER, base_id INTEGER, title TEXT, status TEXT, restricted INTEGER,
      published_at TEXT, withdrawn_at TEXT)`,
    `CREATE TABLE reading_history (reader_id INTEGER, base_id INTEGER, note_id INTEGER, opened_at TEXT)`,
    `CREATE TABLE product_versions (id INTEGER PRIMARY KEY, base_id INTEGER, title TEXT,
      price30 NUMERIC, price365 NUMERIC, status TEXT)`,
    `CREATE TABLE orders (id INTEGER PRIMARY KEY, reference TEXT UNIQUE, buyer_id INTEGER,
      base_id INTEGER, title TEXT, version_id INTEGER, amount NUMERIC, term_days NUMERIC,
      status TEXT, provider TEXT, paid_at TEXT, updated_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
    `CREATE TABLE order_shares (order_id INTEGER PRIMARY KEY,creator_id INTEGER,terms_id INTEGER,share_bps INTEGER,creator_amount INTEGER)`,
    `CREATE TRIGGER capture_order_share AFTER INSERT ON orders BEGIN SELECT 1; END`,
    `CREATE TABLE grants (id INTEGER PRIMARY KEY, buyer_id INTEGER, base_id INTEGER,
      order_id INTEGER UNIQUE, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
      revoked_at TEXT, created_at TEXT, updated_at TEXT)`,
    `CREATE TABLE audit_events (id INTEGER PRIMARY KEY, actor_id INTEGER, action TEXT, target TEXT, reason TEXT,
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`,
    `INSERT INTO users (id, role) VALUES (1, 'reader'), (2, 'reader'), (3, 'creator'), (4, 'admin')`,
    `UPDATE users SET phone = '+8613900000001' WHERE id = 1`,
    `INSERT INTO product_versions VALUES (11, 7, '已审核', 990, 8800, 'approved'),
      (12, 7, '待审核', 1, 1, 'pending')`,
  ].map((sql) => db.prepare(sql)))
  const migration = { db: { run: (sql: string) => db.prepare(sql).run() } } as unknown as Parameters<typeof up>[0]
  await up(migration)
  await retries(migration)
  await addScope(migration)
  await changeChannel(migration)
}, 30000)

beforeEach(async () => {
  vi.stubEnv('OKB_ENV', undefined)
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
    'DELETE FROM payment_ledger', 'DELETE FROM order_shares', 'DELETE FROM grants', 'DELETE FROM orders',
    'DELETE FROM notes', 'DELETE FROM reading_history', 'DELETE FROM knowledge_bases', 'UPDATE users SET disabled = 0',
    `INSERT INTO knowledge_bases VALUES (7, 3, '草稿', 5, 8, 11, 'active', 0, 0, null)`,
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
    const { results } = await db.prepare("SELECT actor_id,action,target,reason FROM audit_events WHERE action = 'order.refund' AND target = ?")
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

describe('payment and reviewed refunds', () => {
  const secret = crypto.randomUUID()
  const account = 'acct_example'
  const hosted = 'https://checkout.airwallex.com/pay?s=example'
  function configure() {
    vi.stubEnv('OKB_SANDBOX', '0')
    vi.stubEnv('AIRWALLEX_ENV', 'demo')
    vi.stubEnv('AIRWALLEX_ACCOUNT_ID', account)
    vi.stubEnv('AIRWALLEX_CLIENT_ID', crypto.randomUUID())
    vi.stubEnv('AIRWALLEX_API_KEY', crypto.randomUUID())
    vi.stubEnv('AIRWALLEX_WEBHOOK_SECRET', secret)
  }
  const jobSecret = crypto.randomUUID()
  const old = new Date(Date.now() - 24 * 3600_000).toISOString()

  function job(key = jobSecret) {
    return runJob(new Request('https://preview.example/api/internal/payments/reconcile', {
      method: 'POST', headers: { authorization: 'Bearer ' + key },
    }))
  }

  async function runDue() {
    vi.stubEnv('OKB_RECONCILE_SECRET', jobSecret)
    const response = await job()
    expect(response.status).toBe(200)
    return await response.json() as { processed: number; resolved: number; deferred: number; manual: number }
  }

  async function due() {
    await db.prepare('UPDATE payment_ledger SET retry_at=0,refund_busy_until=NULL WHERE retry_at IS NOT NULL').run()
  }

  async function timedOutRefund() {
    const { reference, refund } = await prepare()
    await syncBuyerPayment(reference)
    await requestRefund(reference, '选错')
    vi.mocked(airwallex.createRefund).mockRejectedValueOnce(new airwallex.AirwallexError('unknown'))
    await expect(reviewRefund(reference, 'approve', '通过', await latestRequest(reference))).rejects.toThrow()
    await due()
    return { reference, refund }
  }

  async function latestRequest(reference: string) {
    const item = (await adminTransactions([reference])).get(reference)
    return item!.requestId!
  }

  async function prepare() {
    configure()
    const reference = await createOrder(checkout())
    const session = { id: 'bco_okb', reference, amount: 990, currency: 'CNY',
      status: 'COMPLETED', paymentIntent: 'int_okb', url: null }
    const refund = { id: 'rfd_okb', paymentIntent: 'int_okb', reference, amount: 990, currency: 'CNY', status: 'ACCEPTED' }
    vi.spyOn(airwallex, 'createSession').mockResolvedValue({ id: session.id, url: hosted })
    vi.spyOn(airwallex, 'findSession').mockResolvedValue(null)
    vi.spyOn(airwallex, 'getSession').mockResolvedValue(session)
    vi.spyOn(airwallex, 'createRefund').mockResolvedValue(refund)
    vi.spyOn(airwallex, 'getRefund').mockResolvedValue(refund)
    vi.spyOn(airwallex, 'findRefund').mockResolvedValue(null)
    vi.spyOn(airwallex, 'getPaymentStatus').mockResolvedValue('SUCCEEDED')
    await startCheckout(reference)
    return { reference, session, refund }
  }

  function notify(reference: string, type = 'checkout_session.completed', valid = true) {
    const id = type.startsWith('checkout') ? 'bco_okb' : type.startsWith('refund') ? 'rfd_okb' : 'int_okb'
    const raw = JSON.stringify({ id: 'evt_' + type.replaceAll('.', '_') + reference, name: type, account_id: account,
      data: { object: { id, merchant_order_id: reference, metadata: { reference } } } })
    const timestamp = String(Date.now())
    const signature = createHmac('sha256', valid ? secret : 'wrong').update(timestamp + raw).digest('hex')
    return webhook(new Request('https://preview.example/api/payments/airwallex/webhook', {
      method: 'POST', body: raw, headers: { 'x-timestamp': timestamp, 'x-signature': signature },
    }))
  }

  it.each(['staging', 'production'])('never falls back to simulated payments in %s', async environment => {
    vi.stubEnv('OKB_ENV', environment)
    await expect(createOrder(checkout())).rejects.toThrow('模拟支付未开放')
    expect(await db.prepare('SELECT COUNT(*) AS n FROM orders').first('n')).toBe(0)
  })

  it('requires creator terms before accepting a new Airwallex order', async () => {
    configure()
    await db.prepare('DELETE FROM creator_terms WHERE creator_id=3').run()
    try {
      expect((await checkoutOffer(7))?.canSell).toBe(0)
      await expect(createOrder(checkout())).rejects.toThrow()
      expect(await db.prepare('SELECT COUNT(*) AS n FROM orders').first('n')).toBe(0)
    } finally {
      await db.prepare('INSERT INTO creator_terms (creator_id) VALUES (3)').run()
    }
  })

  it('binds current consent before checkout but still settles a payment started before a terms update', async () => {
    const { reference } = await prepare()
    const old = await createOrder(checkout())
    const proof = await db.prepare("SELECT reason FROM audit_events WHERE target=? AND action='order.create'")
      .bind('orders:' + old).first<string>('reason')
    expect(JSON.parse(proof!)).toEqual(['terms+privacy+payment', 7, 11, '已审核', 30, 990, 'airwallex', legalVersion])
    await db.prepare(`UPDATE audit_events SET reason=json_set(reason,'$[7]','previous')
      WHERE action='order.create' AND target IN (?,?)`).bind('orders:' + old, 'orders:' + reference).run()
    await expect(startCheckout(old)).rejects.toThrow()
    await expect(startCheckout(reference)).rejects.toThrow()
    expect(airwallex.createSession).toHaveBeenCalledTimes(1)
    await syncBuyerPayment(reference)
    expect((await buyerReceipt(reference))?.status).toBe('paid')
    expect((await buyerReceipt(old))?.status).toBe('pending')
  })

  it('prevents writes, callbacks and compensation on historical Stripe orders', async () => {
    const { reference } = await prepare()
    await db.prepare("UPDATE orders SET provider='stripe' WHERE reference=?").bind(reference).run()
    await due()
    await expect(startCheckout(reference)).rejects.toThrow()
    await expect(cancelOrder(reference)).rejects.toThrow()
    await syncBuyerPayment(reference)
    expect((await runDue()).processed).toBe(0)
    expect((await notify(reference)).status).toBe(503)
    vi.stubEnv('OKB_SANDBOX', '1')
    await expect(confirmSandboxOrder(reference)).rejects.toThrow()
    await expect(cancelOrder(reference)).rejects.toThrow()
    await db.prepare("UPDATE orders SET status='paid',paid_at='2026-01-01' WHERE reference=?").bind(reference).run()
    await expect(requestRefund(reference, '退订')).rejects.toThrow()
    await expect(refundOrder(reference, '退订')).rejects.toThrow()
    vi.stubEnv('OKB_SANDBOX', '0')
    await expect(reconcileOrder(reference)).rejects.toThrow()
    await expect(reviewRefund(reference, 'reject', '旧渠道', 1)).rejects.toThrow()
    await expect(reviewRefund(reference, 'approve', '旧渠道', 1)).rejects.toThrow()
    expect((await buyerReceipt(reference))?.provider).toBe('stripe')
    expect(airwallex.getSession).not.toHaveBeenCalled()
    expect(airwallex.createRefund).not.toHaveBeenCalled()
    expect(await db.prepare('SELECT issue,refund_status,retry_count FROM payment_ledger').first())
      .toEqual({ issue: null, refund_status: null, retry_count: 0 })
    expect((await adminTransactions([reference])).get(reference)?.events.map(e => e.action))
      .toEqual(['order.create', 'checkout.created'])
  })

  it('never rebinds an order, starts a refund or runs a retry after switching merchants', async () => {
    const { reference } = await prepare()
    await syncBuyerPayment(reference)
    await requestRefund(reference, '退订')
    const requestId = await latestRequest(reference)
    const second = checkout()
    await createOrder(second)
    vi.mocked(airwallex.createSession).mockResolvedValueOnce({ id: 'bco_second', url: hosted })
    await startCheckout(second.reference)
    await due()
    vi.stubEnv('AIRWALLEX_ACCOUNT_ID', 'acct_other')
    await expect(startCheckout(second.reference)).rejects.toThrow()
    await expect(syncBuyerPayment(second.reference)).rejects.toThrow()
    await expect(cancelOrder(second.reference)).rejects.toThrow()
    await expect(reconcileOrder(reference)).rejects.toThrow()
    await expect(reviewRefund(reference, 'approve', '通过', requestId)).rejects.toThrow()
    expect((await runDue()).processed).toBe(0)
    expect(airwallex.getSession).toHaveBeenCalledTimes(1)
    expect(airwallex.createRefund).not.toHaveBeenCalled()
    expect((await buyerRefunds([reference])).get(reference)?.status).toBe('requested')
  })

  it('recovers a lost checkout response without a second create and reuses only the original active URL', async () => {
    const { reference, session } = await prepare()
    await db.prepare('UPDATE payment_ledger SET session_id=NULL,retry_at=0').run()
    await expect(startCheckout(reference)).rejects.toThrow()
    vi.mocked(airwallex.findSession).mockResolvedValueOnce(session.id)
    vi.mocked(airwallex.getSession).mockResolvedValue({ ...session, status: 'ACTIVE', paymentIntent: null, url: hosted })
    expect((await runDue()).deferred).toBe(1)
    await expect(startCheckout(reference)).resolves.toBe(hosted)
    expect(airwallex.createSession).toHaveBeenCalledTimes(1)
    expect(airwallex.getPaymentStatus).not.toHaveBeenCalled()
    expect((await buyerReceipt(reference))?.startsAt).toBeNull()
  })

  it('flags a late refund failure after acceptance and never refunds or grants twice', async () => {
    const { reference, refund } = await prepare()
    await syncBuyerPayment(reference)
    await requestRefund(reference, '退订')
    await reviewRefund(reference, 'approve', '通过', await latestRequest(reference))
    vi.mocked(airwallex.getRefund).mockResolvedValueOnce({ ...refund, status: 'FAILED' })
    expect((await notify(reference, 'refund.failed')).status).toBe(503)
    expect(await adminQueue()).toMatchObject([{ reference, issue: expect.stringContaining('渠道结果不一致') }])
    expect(await buyerReceipt(reference)).toMatchObject({ status: 'refunded', startsAt: null })
    expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
    expect(await db.prepare('SELECT count(*) AS n FROM grants').first('n')).toBe(1)
  })

  it('checks out through Airwallex, resumes three days later and refunds through the original payment', async () => {
    configure()
    const input = checkout()
    const { reference } = input
    const session = { id: 'bco_okb', mode: 'PAYMENT', ui_mode: 'HOSTED', account_id: account,
      currency: 'CNY', metadata: { reference, amount: '990' }, payment_intent_data: { merchant_order_id: reference } }
    const refund = { id: 'rfd_okb', payment_intent_id: 'int_okb', amount: 9.9, currency: 'CNY',
      request_id: 'okb-refund-' + reference, metadata: { reference } }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const path = new URL(String(url)).pathname
      if (path === '/api/v1/authentication/login') return Response.json({
        token: crypto.randomUUID(), expires_at: new Date(Date.now() + 1800_000).toISOString(),
      })
      if (path === '/api/v1/checkout/checkout_sessions/create') {
        expect(JSON.parse(String(init?.body))).toMatchObject({
          line_items: [{ price: { unit_amount: 9.9, currency: 'CNY' }, quantity: 1 }],
          metadata: { reference }, payment_intent_data: { merchant_order_id: reference },
        })
        return Response.json({ ...session, status: 'ACTIVE', url: hosted })
      }
      if (path === '/api/v1/checkout/checkout_sessions/bco_okb') return Response.json({
        ...session, status: 'COMPLETED', payment_intent_id: 'int_okb',
      })
      if (path === '/api/v1/pa/payment_intents/int_okb') return Response.json({
        id: 'int_okb', merchant_order_id: reference, amount: 9.9, currency: 'CNY', status: 'SUCCEEDED',
      })
      if (path === '/api/v1/pa/refunds/create') {
        expect(JSON.parse(String(init?.body))).toMatchObject({ payment_intent_id: 'int_okb', amount: 9.9 })
        return Response.json({ ...refund, status: 'RECEIVED' })
      }
      if (path === '/api/v1/pa/refunds/rfd_okb') return Response.json({ ...refund, status: 'ACCEPTED' })
      throw new Error('unexpected request')
    })
    await createOrder(input)
    await expect(startCheckout(reference)).resolves.toBe(hosted)
    expect(await readerLibrary(1)).toEqual([])
    expect((await notify(reference)).status).toBe(200)
    await db.prepare("INSERT INTO notes VALUES (8,7,'会员笔记','published',0,'2026-01-01',NULL)").run()
    await db.prepare('INSERT INTO reading_history VALUES (1,7,8,?)').bind(new Date().toISOString()).run()
    const later = Date.now() + 3 * 86400000
    expect((await readerLibrary(1, later))[0]).toMatchObject({ readable: true, recent: { id: 8 } })
    expect(await readerLibrary(2, later)).toEqual([])
    await requestRefund(reference, '选错期限')
    await reviewRefund(reference, 'approve', '已核对', await latestRequest(reference))
    expect((await readerLibrary(1, later))[0].readable).toBe(true)
    expect((await notify(reference, 'refund.accepted')).status).toBe(200)
    expect((await readerLibrary(1, later))[0]).toMatchObject({ readable: false, recent: null })
    expect(fetchMock).toHaveBeenCalledTimes(6)
  })

  it('fulfills only verified matching payments once when return and notifications race', async () => {
    const { reference, session } = await prepare()
    await expect(confirmSandboxOrder(reference)).rejects.toThrow()
    viewer.mockResolvedValueOnce(null)
    await expect(createOrder({ ...checkout(), buyerId: null, phone: '13900000001' })).rejects.toThrow()
    viewer.mockResolvedValueOnce({ id: 2 })
    await expect(startCheckout(reference)).rejects.toThrow()
    expect((await notify(reference, undefined, false)).status).toBe(400)
    expect(airwallex.getSession).not.toHaveBeenCalled()
    vi.mocked(airwallex.getSession).mockResolvedValueOnce({ ...session, amount: 1 })
    expect((await notify(reference)).status).toBe(503)
    expect((await adminQueue())[0]?.reference).toBe(reference)
    expect((await buyerReceipt(reference))?.startsAt).toBeNull()
    const [callback] = await Promise.all([notify(reference), syncBuyerPayment(reference)])
    expect(callback.status).toBe(200)
    expect((await notify(reference)).status).toBe(200)
    expect(await adminQueue()).toEqual([])
    expect(await buyerReceipt(reference)).toMatchObject({ status: 'paid', provider: 'airwallex' })
    expect(await db.prepare('SELECT COUNT(*) AS n FROM grants').first('n')).toBe(1)
    const summary = (await adminTransactions([reference])).get(reference)!
    expect(summary.events.filter(e => e.action === 'order.confirm')).toHaveLength(1)
    expect(summary.events.filter(e => e.action === 'checkout_session.completed')).toHaveLength(1)
    expect(summary.paymentIntent).toBe(session.paymentIntent)
    expect(summary.sessionId).toBe(session.id)
  })

  it('keeps access through rejection and processing, revokes after confirmed refund', async () => {
    const { reference, refund } = await prepare()
    await syncBuyerPayment(reference)
    viewer.mockResolvedValueOnce({ id: 2 })
    await expect(requestRefund(reference, '退订')).rejects.toThrow()
    await requestRefund(reference, '买错了')
    const original = await latestRequest(reference)
    await expect(requestRefund(reference, '重复')).rejects.toThrow()
    requireRole.mockResolvedValueOnce({ id: 2 })
    await expect(reviewRefund(reference, 'approve', '错误身份', original)).rejects.toThrow()
    await reviewRefund(reference, 'reject', '请补充说明', await latestRequest(reference))
    expect(airwallex.createRefund).not.toHaveBeenCalled()
    expect((await buyerRefunds([reference])).get(reference)?.status).toBe('rejected')
    await requestRefund(reference, '重复订阅')
    await expect(reviewRefund(reference, 'approve', '过期表单', original)).rejects.toThrow()
    vi.mocked(airwallex.createRefund).mockResolvedValueOnce({ ...refund, status: 'RECEIVED' })
    const current = await latestRequest(reference)
    const results = await Promise.allSettled([reviewRefund(reference, 'approve', '核对通过', current),
      reviewRefund(reference, 'approve', '重复审核', current)])
    expect(results.filter(item => item.status === 'fulfilled')).toHaveLength(1)
    expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
    expect((await buyerReceipt(reference))?.startsAt).toBeTruthy()
    expect((await buyerRefunds([reference])).get(reference)?.status).toBe('processing')
    viewer.mockResolvedValueOnce({ id: 2 })
    expect((await buyerRefunds([reference])).size).toBe(0)
    vi.mocked(airwallex.getRefund).mockResolvedValueOnce({ ...refund, paymentIntent: 'int_wrong' })
    expect((await notify(reference, 'refund.accepted')).status).toBe(503)
    expect((await buyerReceipt(reference))?.startsAt).toBeTruthy()
    expect((await notify(reference, 'refund.accepted')).status).toBe(200)
    expect((await notify(reference, 'refund.accepted')).status).toBe(200)
    expect((await notify(reference)).status).toBe(200)
    expect(await buyerReceipt(reference)).toMatchObject({ status: 'refunded', startsAt: null })
    const summary = (await adminTransactions([reference])).get(reference)!
    expect(summary.refundId).toBe(refund.id)
    expect(summary.revokedAt).toBeTruthy()
    expect(summary.events.filter(e => e.action === 'order.refund')).toHaveLength(1)
    expect(await adminQueue()).toEqual([])
  })

  it('reconciles an uncertain refund without sending a second refund after a channel response', async () => {
    const { reference, refund } = await prepare()
    await syncBuyerPayment(reference)
    await requestRefund(reference, '重购')
    vi.mocked(airwallex.createRefund).mockRejectedValueOnce(new Error('timeout'))
    await expect(reviewRefund(reference, 'approve', '核实', await latestRequest(reference))).rejects.toThrow()
    expect((await buyerReceipt(reference))?.status).toBe('paid')
    expect((await adminQueue())[0].reference).toBe(reference)
    vi.mocked(airwallex.getRefund).mockResolvedValueOnce({ ...refund, status: 'FAILED' })
    expect((await notify(reference, 'refund.failed')).status).toBe(200)
    expect((await buyerRefunds([reference])).get(reference)?.status).toBe('failed')
    expect((await buyerReceipt(reference))?.startsAt).toBeTruthy()
    await reconcileOrder(reference)
    expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
    expect((await buyerReceipt(reference))?.status).toBe('refunded')
  })

  it('recovers the session from a signed event after an interrupted checkout write', async () => {
    const { reference } = await prepare()
    await db.prepare('UPDATE payment_ledger SET session_id=NULL WHERE reference=?').bind(reference).run()
    expect((await notify(reference)).status).toBe(200)
    expect((await buyerReceipt(reference))?.status).toBe('paid')
    expect((await adminTransactions([reference])).get(reference)?.sessionId).toBe('bco_okb')
  })

  it('closes only an expired unpaid session and never issues a grant', async () => {
    const { reference, session } = await prepare()
    vi.spyOn(airwallex, 'cancelSession').mockResolvedValue()
    vi.mocked(airwallex.getSession).mockResolvedValue({ ...session, status: 'EXPIRED', paymentIntent: null })
    await cancelOrder(reference)
    expect(await buyerReceipt(reference)).toMatchObject({ status: 'cancelled', startsAt: null })
    expect(airwallex.cancelSession).toHaveBeenCalledWith(session.id)
  })

  it('reports a completed but unconfirmed session as not payable and an active one as payable', async () => {
    const { reference, session } = await prepare()
    vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('PENDING')
    await expect(syncBuyerPayment(reference)).resolves.toMatchObject({ payable: false })
    vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('REQUIRES_PAYMENT_METHOD')
    await expect(syncBuyerPayment(reference)).resolves.toMatchObject({ payable: false })
    expect((await buyerReceipt(reference))?.status).toBe('pending')
    vi.mocked(airwallex.getSession).mockResolvedValue({ ...session, status: 'ACTIVE', paymentIntent: null, url: hosted })
    await expect(syncBuyerPayment(reference)).resolves.toMatchObject({ payable: true })
  })

  it('migrates outstanding Stripe work without restarting existing exceptions or changing refunds', async () => {
    const legacy = new DatabaseSync(':memory:')
    try {
      legacy.exec(`CREATE TABLE payment_ledger(reference TEXT PRIMARY KEY,started_at TEXT,refund_status TEXT,issue TEXT);
        CREATE TABLE orders(reference TEXT PRIMARY KEY,provider TEXT,status TEXT);
        INSERT INTO orders VALUES ('new','stripe','pending'),('pay','stripe','pending'),('review','stripe','paid'),
          ('refund','stripe','paid'),('exception','stripe','paid'),('local','sandbox','paid');
        INSERT INTO payment_ledger VALUES ('new',NULL,NULL,NULL),('pay','started',NULL,NULL),
          ('review','started','requested',NULL),('refund','started','processing',NULL),
          ('exception','started','processing','核对金额'),('local',NULL,'processing',NULL);`)
      const args = { db: { run: (sql: string) => legacy.exec(sql) } }
      await retries(args as unknown as Parameters<typeof retries>[0])
      expect(legacy.prepare('SELECT reference FROM payment_ledger WHERE retry_at IS NOT NULL ORDER BY reference').all())
        .toEqual([{ reference: 'pay' }, { reference: 'refund' }])
      await dropRetries(args as unknown as Parameters<typeof dropRetries>[0])
      expect(legacy.prepare("SELECT * FROM payment_ledger WHERE reference='exception'").get())
        .toEqual({ reference: 'exception', started_at: 'started', refund_status: 'processing', issue: '核对金额' })
    } finally {
      legacy.close()
    }
  })

  it('authenticates the job, processes one claim per order and excludes settled orders', async () => {
    const { reference } = await prepare()
    await due()
    vi.stubEnv('OKB_RECONCILE_SECRET', '')
    expect((await job()).status).toBe(503)
    vi.stubEnv('OKB_RECONCILE_SECRET', jobSecret)
    expect((await job('wrong')).status).toBe(401)
    expect(airwallex.getSession).not.toHaveBeenCalled()
    const results = await Promise.all([runDue(), runDue()])
    expect(results.map(r => r.processed).sort()).toEqual([0, 1])
    expect(airwallex.getSession).toHaveBeenCalledTimes(1)
    expect(airwallex.createSession).toHaveBeenCalledTimes(1)
    expect((await buyerReceipt(reference))?.status).toBe('paid')
    expect((await runDue()).processed).toBe(0)
    expect(await db.prepare('SELECT retry_at FROM payment_ledger').first('retry_at')).toBeNull()
  })

  it('bounds a batch and backs off without repeatedly checking the same orders', async () => {
    const { session } = await prepare()
    for (let i = 1; i < 5; i++) {
      vi.mocked(airwallex.createSession).mockResolvedValueOnce({ id: 'bco_' + i, url: 'https://checkout.airwallex.com/ok' })
      await startCheckout(await createOrder(checkout()))
    }
    vi.mocked(airwallex.getSession).mockRejectedValue(new airwallex.AirwallexError('unknown'))
    await due()
    expect(await runDue()).toEqual({ processed: 4, deferred: 4, resolved: 0, manual: 0 })
    expect((await runDue()).processed).toBe(1)
    expect((await runDue()).processed).toBe(0)
    const first = await db.prepare('SELECT retry_at FROM payment_ledger WHERE session_id=?').bind(session.id)
      .first<number>('retry_at')
    expect(first).toBeGreaterThan(Date.now() + 240_000)
    await db.prepare('UPDATE payment_ledger SET retry_at=0 WHERE session_id=?').bind(session.id).run()
    expect((await runDue()).deferred).toBe(1)
    const second = await db.prepare('SELECT retry_at FROM payment_ledger WHERE session_id=?').bind(session.id)
      .first<number>('retry_at')
    expect(second).toBeGreaterThan(first! + 240_000)
    await db.prepare('UPDATE payment_ledger SET retry_at=0,retry_count=17 WHERE session_id=?').bind(session.id).run()
    expect((await runDue()).manual).toBe(1)
    expect((await runDue()).processed).toBe(0)
    expect(await adminQueue()).toContainEqual(expect.objectContaining({ issue: expect.stringContaining('次数') }))
  })

  it('keeps an expired unknown checkout for review without creating or cancelling a payment', async () => {
    const { reference } = await prepare()
    await db.prepare('UPDATE payment_ledger SET session_id=NULL,started_at=?,retry_at=0').bind(old).run()
    expect((await runDue()).manual).toBe(1)
    await expect(startCheckout(reference)).rejects.toThrow()
    await expect(cancelOrder(reference)).rejects.toThrow()
    expect(airwallex.createSession).toHaveBeenCalledTimes(1)
    expect(airwallex.getSession).not.toHaveBeenCalled()
    expect((await buyerReceipt(reference))?.status).toBe('pending')
    expect((await runDue()).processed).toBe(0)
    expect((await notify(reference)).status).toBe(200)
    expect((await buyerReceipt(reference))?.status).toBe('paid')
    expect(await adminQueue()).toEqual([])
  })

  it('keeps asynchronous failures in review even after another unpaid result', async () => {
    const { reference } = await prepare()
    vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('PENDING')
    await due()
    expect((await runDue()).deferred).toBe(1)
    vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('REQUIRES_PAYMENT_METHOD')
    await due()
    expect((await runDue()).manual).toBe(1)
    vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('PENDING')
    await reconcileOrder(reference)
    expect(await adminQueue()).toMatchObject([{ reference, issue: '异步付款失败，请核对原单。' }])
    expect((await runDue()).processed).toBe(0)
    expect((await buyerReceipt(reference))?.startsAt).toBeNull()
    vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('SUCCEEDED')
    expect((await notify(reference, 'payment_intent.succeeded')).status).toBe(200)
    expect(await adminQueue()).toEqual([])
  })

  it('does not refund requests, rejections or unverified approvals', async () => {
    const { reference } = await prepare()
    await syncBuyerPayment(reference)
    await requestRefund(reference, '退订')
    await db.prepare('UPDATE payment_ledger SET retry_at=0').run()
    expect((await runDue()).processed).toBe(0)
    await reviewRefund(reference, 'reject', '拒绝', await latestRequest(reference))
    await db.prepare('UPDATE payment_ledger SET retry_at=0').run()
    expect((await runDue()).processed).toBe(0)
    await db.prepare("UPDATE payment_ledger SET refund_status='processing',reviewer_id=1").run()
    expect((await runDue()).manual).toBe(1)
    await expect(reconcileOrder(reference)).rejects.toThrow()
    expect(airwallex.createRefund).not.toHaveBeenCalled()
    expect(airwallex.findRefund).not.toHaveBeenCalled()
    expect((await buyerReceipt(reference))?.startsAt).toBeTruthy()
  })

  it('retries an approved refund once under concurrent jobs, then polls only its ID', async () => {
    const { reference, refund } = await timedOutRefund()
    vi.mocked(airwallex.createRefund).mockResolvedValueOnce({ ...refund, status: 'RECEIVED' })
    const results = await Promise.all([runDue(), runDue()])
    expect(results.map(r => r.deferred).sort()).toEqual([0, 1])
    expect(airwallex.findRefund).toHaveBeenCalledTimes(1)
    expect(airwallex.createRefund).toHaveBeenCalledTimes(2)
    expect(vi.mocked(airwallex.createRefund).mock.calls[1]).toEqual(vi.mocked(airwallex.createRefund).mock.calls[0])
    expect((await buyerReceipt(reference))?.startsAt).toBeTruthy()
    await due()
    expect((await runDue()).resolved).toBe(1)
    expect(airwallex.getRefund).toHaveBeenCalledWith(refund.id)
    expect(airwallex.createRefund).toHaveBeenCalledTimes(2)
    expect((await buyerReceipt(reference))?.status).toBe('refunded')
    expect(await adminQueue()).toEqual([])
  })

  it('excludes a simultaneous manual refund retry while a scheduled write is in flight', async () => {
    const { reference, refund } = await timedOutRefund()
    vi.mocked(airwallex.createRefund).mockImplementationOnce(async () => {
      await expect(reconcileOrder(reference)).rejects.toThrow()
      return refund
    })
    expect((await runDue()).resolved).toBe(1)
    expect(airwallex.createRefund).toHaveBeenCalledTimes(2)
    expect((await buyerReceipt(reference))?.status).toBe('refunded')
    expect(await adminQueue()).toEqual([])
  })

  it('keeps checking an identified session after checkout retries expire', async () => {
    const { reference, session } = await prepare()
    await db.prepare('UPDATE payment_ledger SET started_at=?,retry_at=0,retry_count=16').bind(old).run()
    vi.mocked(airwallex.getSession).mockResolvedValue({ ...session, paymentIntent: null, status: 'EXPIRED' })
    expect((await runDue()).resolved).toBe(1)
    expect((await buyerReceipt(reference))?.status).toBe('cancelled')
    expect(airwallex.createSession).toHaveBeenCalledTimes(1)
    expect(await adminQueue()).toEqual([])
  })

  it('recovers a matching refund by payment intent even after the safe retry window', async () => {
    const { reference, refund } = await timedOutRefund()
    vi.mocked(airwallex.findRefund).mockResolvedValue(refund)
    await db.prepare('UPDATE payment_ledger SET reviewed_at=?').bind(old).run()
    expect((await runDue()).resolved).toBe(1)
    expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
    expect((await buyerReceipt(reference))?.status).toBe('refunded')
  })

  it('holds an ambiguous refund lookup for review without posting again after the list clears', async () => {
    const { reference } = await timedOutRefund()
    vi.mocked(airwallex.findRefund).mockRejectedValueOnce(new airwallex.AirwallexError('invalid_response'))
    expect((await runDue()).manual).toBe(1)
    await expect(reconcileOrder(reference)).rejects.toThrow()
    expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
    expect((await runDue()).processed).toBe(0)
    expect((await buyerReceipt(reference))?.startsAt).toBeTruthy()
  })

  it('never resends an expired unknown refund, including from manual reconciliation', async () => {
    const { reference } = await timedOutRefund()
    await db.prepare('UPDATE payment_ledger SET reviewed_at=?').bind(old).run()
    expect((await runDue()).manual).toBe(1)
    expect((await adminQueue())[0].issue).toContain('安全重试时限')
    await expect(reconcileOrder(reference)).rejects.toThrow()
    expect((await runDue()).processed).toBe(0)
    expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
    expect((await buyerReceipt(reference))?.startsAt).toBeTruthy()
    expect((await notify(reference, 'refund.accepted')).status).toBe(200)
    expect((await buyerReceipt(reference))?.status).toBe('refunded')
  })

  it.each(['REQUIRES_ACTION', 'FAILED', 'CANCELLED', 'UNKNOWN'])(
    'sends a %s refund to manual review and preserves access', async status => {
      const { reference, refund } = await timedOutRefund()
      vi.mocked(airwallex.findRefund).mockResolvedValue({ ...refund, status })
      expect((await runDue()).manual).toBe(1)
      expect((await runDue()).processed).toBe(0)
      expect((await adminQueue())[0].reference).toBe(reference)
      expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
      expect((await buyerReceipt(reference))?.startsAt).toBeTruthy()
    },
  )

  it('rolls back failed revocation and blocks a stale direct refund during review', async () => {
    const reference = await createOrder(checkout())
    await confirmSandboxOrder(reference)
    await requestRefund(reference, '退款测试')
    await expect(refundOrder(reference, '旧窗口')).rejects.toThrow()
    await db.prepare("CREATE TRIGGER fail_revoke BEFORE UPDATE ON grants BEGIN SELECT RAISE(ABORT,'test'); END").run()
    try {
      await expect(reviewRefund(reference, 'approve', '核对完成', await latestRequest(reference))).rejects.toThrow()
      expect((await buyerReceipt(reference))?.startsAt).toBeTruthy()
      expect((await buyerRefunds([reference])).get(reference)?.status).toBe('processing')
    } finally {
      await db.prepare('DROP TRIGGER fail_revoke').run()
    }
    await reconcileOrder(reference)
    expect(await buyerReceipt(reference)).toMatchObject({ status: 'refunded', startsAt: null })
  })
})
