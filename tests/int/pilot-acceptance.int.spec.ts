import * as fc from 'fast-check'
import * as channelStatement from '@/packages/airwallex/statement'
vi.mock('@/packages/airwallex/statement', () => ({
  airwallexScope: () => 'demo:acct_test', airwallexMode: () => 'demo', statementPage: vi.fn(),
}))
import { adminQueue, adminTransactions, buyerRefunds } from '@/packages/payments/history'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as status } from '@/app/(frontend)/api/payments/status/route'
import { readerLibrary } from '@/packages/reading/library'
import { isReady } from '@/packages/health/server'
import { buyerReceipt, cancelOrder, createOrder } from '@/packages/payments/orders'
import { reconciliationReport, runReconciliation } from '@/packages/reconciliation/report'
import * as airwallex from '@/packages/airwallex'
import {
  processAirwallexEvent, reconcileDuePayments, reconcileOrder,
  requestRefund, reviewRefund, startCheckout, syncBuyerPayment,
} from '@/packages/payments/process'
import { migrations } from '@/migrations'
import { businessReport, businessSql } from '../../scripts/ops-release.mjs'

let db: DatabaseSync
let buyer: number
const reference = 'a'.repeat(32)
const paid = { reference, id: 'bco_pilot', amount: 990, currency: 'CNY', paymentIntent: 'int_pilot',
  status: 'COMPLETED', url: null }
const refund = { reference, id: 'rfd_pilot', amount: 990, currency: 'CNY', paymentIntent: 'int_pilot', status: 'SETTLED' }

vi.mock('@/packages/identity/session', () => ({ viewer: async () => ({ id: buyer }), requireRole: async () => ({ id: 4 }) }))
vi.mock('@/packages/airwallex', async importOriginal => ({
  AirwallexError: (await importOriginal<typeof import('@/packages/airwallex')>()).AirwallexError,
  airwallexEnabled: () => true, airwallexScope: () => 'demo:acct_test',
  createSession: vi.fn(), getSession: vi.fn(), cancelSession: vi.fn(),
  getPaymentStatus: vi.fn(), createRefund: vi.fn(), getRefund: vi.fn(), findRefund: vi.fn(),
}))
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: (parts: TemplateStringsArray) => parts.join('') }))
vi.mock('@/packages/storage/server', () => ({ database: async () => ({ prepare, batch }) }))

function prepare(sql: string, values: SQLInputValue[] = []) {
  const statement = db.prepare(sql)
  return {
    bind: (...args: SQLInputValue[]) => prepare(sql, args),
    first: () => statement.get(...values) ?? null,
    all: () => ({ results: statement.all(...values) }),
    run: () => ({ meta: statement.run(...values) }),
  }
}

function batch(statements: ReturnType<typeof prepare>[]) {
  db.exec('SAVEPOINT batch')
  try {
    const results = statements.map(statement => {
      const rows = statement.all()
      return { ...rows, meta: db.prepare('SELECT changes() AS changes').get() }
    })
    db.exec('RELEASE batch')
    return results
  } catch (error) {
    db.exec('ROLLBACK TO batch; RELEASE batch')
    throw error
  }
}

async function migrate(legacy = false) {
  const inputs = { db: { run: (sql: string) => db.exec(sql) } } as unknown as Parameters<typeof migrations[number]['up']>[0]
  for (const migration of migrations) {
    if (migration.name === '20261216_160000_transactions') {
      db.exec(`INSERT INTO users(id,email,role) VALUES (1,'a@example.test','reader'),(2,'b@example.test','reader'),
          (3,'c@example.test','creator'),(4,'d@example.test','admin');
        INSERT INTO knowledge_bases(id,title,description,category,price30,price365,creator_id,sale_status)
          VALUES (7,'测试','试读','阅读',990,8800,3,'active');
        INSERT INTO product_versions(id,base_id,title,description,category,price30,price365,status)
          VALUES (11,7,'测试','试读','阅读',990,8800,'approved');
        UPDATE knowledge_bases SET effective_version_id=11 WHERE id=7;`)
      if (legacy) {
        db.exec(`INSERT INTO orders(id,reference,buyer_id,base_id,version_id,title,term_days,amount,status,provider,paid_at)
          VALUES (1,'old-paid',1,7,11,'测试',30,990,'paid','sandbox','2026-01-01T00:00:00.000Z'),
                 (2,'old-refunded',2,7,11,'测试',30,990,'refunded','sandbox','2026-01-01T00:00:00.000Z');
          INSERT INTO grants(buyer_id,base_id,order_id,starts_at,ends_at,revoked_at)
          SELECT buyer_id,base_id,id,paid_at,'2026-01-31T00:00:00.000Z',
            CASE WHEN status='refunded' THEN '2026-01-02T00:00:00.000Z' END FROM orders;
          INSERT INTO audit_events(actor_id,action,target,reason) VALUES (4,'order.refund','orders:old-refunded','历史退款');`)
        expect(await isReady()).toBe(false)
      }
    }
    await migration.up(inputs)
  }
  expect(await isReady()).toBe(true)
}

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  buyer = 1
  vi.resetAllMocks()
  vi.stubEnv('AIRWALLEX_SETTLEMENT_CURRENCIES', 'CNY')
  vi.stubEnv('AIRWALLEX_ACCOUNT_ID', 'acct_test')
  vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('SUCCEEDED')
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected external request')))
  vi.mocked(airwallex.createSession).mockResolvedValue({ id: paid.id, url: 'https://checkout.airwallex.com/example' })
  vi.mocked(airwallex.getSession).mockResolvedValue(paid)
  vi.mocked(airwallex.createRefund).mockResolvedValue({ ...refund, status: 'RECEIVED' })
  vi.mocked(airwallex.findRefund).mockResolvedValue(null)
  vi.mocked(airwallex.getRefund).mockResolvedValue(refund)
})

afterEach(() => {
  db.close()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

async function checkout() {
  await migrate()
  await checkoutOnMigratedDatabase()
}

async function checkoutOnMigratedDatabase() {
  db.exec(`INSERT INTO creator_terms(creator_id,actor_id,share_bps,reason) VALUES (3,4,7500,'试运营')`)
  await createOrder({ reference, buyerId: buyer, baseId: 7, versionId: 11, termDays: 30, consent: true })
  await startCheckout(reference)
}

function notify(id: string, type = 'checkout_session.completed') {
  const objectId = type.startsWith('refund.') ? refund.id : type.startsWith('payment_intent.') ? paid.paymentIntent : paid.id
  return processAirwallexEvent({ reference, id, type, objectId })
}

async function approve() {
  await requestRefund(reference, '退订')
  const request = (await adminTransactions([reference])).get(reference)!.requestId!
  return reviewRefund(reference, 'approve', '同意', request)
}

function counts() {
  return db.prepare(`SELECT (SELECT count(*) FROM grants) AS grants,
    (SELECT count(*) FROM grants WHERE revoked_at IS NOT NULL) AS revoked,
    (SELECT count(*) FROM audit_events WHERE action='order.confirm') AS confirmations,
    (SELECT count(*) FROM audit_events WHERE action='order.refund') AS refunds`).get()
}

async function isolatedSample(run: () => Promise<void>) {
  vi.clearAllMocks()
  vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('SUCCEEDED')
  db.exec('SAVEPOINT sample')
  try {
    await run()
  } finally {
    db.exec('ROLLBACK TO sample; RELEASE sample')
  }
}

function metrics() {
  return businessReport([{ success: true, results: db.prepare(businessSql).all() }])
}

describe('pilot order recovery', () => {
  it('[H4] renewed terms never replace the original share snapshot when checkout is retried', async () => {
    await migrate()
    await fc.assert(fc.asyncProperty(
      fc.boolean(),
      fc.constantFrom(30, 365),
      fc.array(fc.integer({ min: 0, max: 10000 }), { minLength: 2, maxLength: 5 }),
      (captured, termDays, terms) => isolatedSample(async () => {
        const input = { reference, buyerId: buyer, baseId: 7, versionId: 11, termDays, consent: true }
        const addTerms = db.prepare("INSERT INTO creator_terms(creator_id,actor_id,share_bps,reason) VALUES (3,4,?,'试运营')")
        addTerms.run(terms[0])
        if (!captured) db.exec('DROP TRIGGER capture_order_share')
        await createOrder(input)
        for (const share of terms.slice(1)) {
          addTerms.run(share)
          await createOrder(input)
        }
        const snapshots = db.prepare('SELECT terms_id,share_bps FROM order_shares').all()
        if (captured) {
          expect(snapshots).toEqual([{ terms_id: 1, share_bps: terms[0] }])
          await startCheckout(reference)
          expect(airwallex.createSession).toHaveBeenCalledTimes(1)
        } else {
          expect(snapshots).toEqual([])
          await expect(startCheckout(reference)).rejects.toThrow('原单待人工核对')
          expect(airwallex.createSession).not.toHaveBeenCalled()
          expect(db.prepare('SELECT started_at,retry_at FROM payment_ledger').get()).toEqual({ started_at: null, retry_at: null })
        }
      }),
    ), { numRuns: 12, examples: [[false, 365, [7500, 5000]], [true, 30, [0, 10000]]] })
  })

  it('[L9] revocation faults roll back the refund until a single retry succeeds', async () => {
    await migrate()
    await fc.assert(fc.asyncProperty(
      fc.constantFrom('BEFORE', 'AFTER'),
      fc.integer({ min: 1, max: 3 }),
      fc.integer({ min: 1, max: 4 }),
      (timing, failures, workers) => isolatedSample(async () => {
        await checkoutOnMigratedDatabase()
        await notify('evt_paid')
        await approve()
        let attempts = 0
        db.function('count_attempt', () => ++attempts)
        db.exec(`CREATE TRIGGER interrupt ${timing} UPDATE OF revoked_at ON grants
          WHEN NEW.revoked_at IS NOT NULL BEGIN
            SELECT count_attempt();
            SELECT RAISE(ABORT,'revocation unavailable');
          END`)
        for (let i = 0; i < failures; i++) {
          await expect(notify('evt_refund', 'refund.accepted')).rejects.toThrow()
          expect(attempts).toBe(i + 1)
          expect(await buyerReceipt(reference), 'failed revocation must leave order paid').toMatchObject({ status: 'paid' })
          expect(await readerLibrary(1)).toMatchObject([{ readable: true }])
          expect(counts()).toEqual({ grants: 1, revoked: 0, confirmations: 1, refunds: 0 })
          expect(db.prepare('SELECT refund_id,refund_status FROM payment_ledger').get())
            .toEqual({ refund_id: refund.id, refund_status: 'processing' })
          expect(db.prepare('SELECT kind,gross FROM revenue_entries').all()).toEqual([{ kind: 'sale', gross: paid.amount }])
        }
        db.exec('DROP TRIGGER interrupt; UPDATE payment_ledger SET retry_at=0 WHERE retry_at IS NOT NULL')
        const retries = await Promise.all(Array.from({ length: workers }, () => reconcileDuePayments()))
        expect(retries.reduce((sum, result) => sum + result.resolved, 0)).toBe(1)
        await notify('evt_refund', 'refund.accepted')
        expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
        expect(counts()).toEqual({ grants: 1, revoked: 1, confirmations: 1, refunds: 1 })
        expect(db.prepare('SELECT count(*) AS n,sum(gross) AS net FROM revenue_entries').get()).toEqual({ n: 2, net: 0 })
        expect(await readerLibrary(1)).toMatchObject([{ readable: false }])
        expect(metrics().ok).toBe(true)
      }),
    ), { numRuns: 12 })
  })

  it('[L10] unresolved asynchronous failures survive duplicate and delayed checks until paid once', async () => {
    await migrate()
    const step = fc.record({
      status: fc.constantFrom('PENDING', 'PENDING_REVIEW', 'REQUIRES_CUSTOMER_ACTION', 'CANCELLED'),
      operation: fc.constantFrom('delayed', 'manual', 'duplicate'),
    })
    await fc.assert(fc.asyncProperty(
      fc.array(step, { minLength: 1, maxLength: 7 }),
      fc.boolean(),
      (steps, manualSuccess) => isolatedSample(async () => {
        await checkoutOnMigratedDatabase()
        vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('PENDING')
        await notify('evt_failed', 'payment_intent.payment_failed')
        const [original] = await adminQueue()
        expect(original).toMatchObject({ reference, issue: expect.stringContaining('异步付款') })
        for (const [index, { status, operation }] of steps.entries()) {
          vi.mocked(airwallex.getPaymentStatus).mockResolvedValue(status)
          if (operation === 'manual') await reconcileOrder(reference)
          else if (operation === 'duplicate') await notify('evt_failed', 'payment_intent.payment_failed')
          else await notify(`evt_delayed_${index}`)
          expect(await adminQueue(), 'pending recheck must preserve the original issue').toMatchObject([{ reference, issue: original.issue }])
          expect(metrics().counts.payment_issue).toBe(1)
          expect(db.prepare('SELECT retry_at FROM payment_ledger').get()).toEqual({ retry_at: null })
          expect((await reconcileDuePayments()).processed).toBe(0)
          expect(await readerLibrary(1)).toEqual([])
        }
        vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('SUCCEEDED')
        if (manualSuccess) await reconcileOrder(reference)
        else await notify('evt_success', 'payment_intent.succeeded')
        await notify('evt_late_failure', 'payment_intent.payment_failed')
        expect(await adminQueue()).toEqual([])
        expect(metrics().ok).toBe(true)
        expect(counts()).toEqual({ grants: 1, revoked: 0, confirmations: 1, refunds: 0 })
      }),
    ), {
      numRuns: 18,
      examples: [[[{ status: 'PENDING', operation: 'manual' }], false]],
    })
  })

  it('[L21] operational alerts and the queue agree on absent, stalled and scheduled retries', async () => {
    await checkout()
    // Stay one minute clear of wall-clock transitions between the two SQL queries.
    await fc.assert(fc.asyncProperty(
      fc.oneof(fc.integer({ min: 1, max: 29 }), fc.integer({ min: 31, max: 180 })),
      fc.option(fc.oneof(fc.integer({ min: -60, max: -11 }), fc.integer({ min: -9, max: 60 }))),
      fc.boolean(),
      async (age, retryOffset, tracked) => {
        db.prepare(`UPDATE payment_ledger SET started_at=datetime('now', ?),
          session_id=?, retry_at=(unixepoch()+?)*1000`).run(
          `-${age} minutes`, tracked ? paid.id : null, retryOffset === null ? null : retryOffset * 60,
        )
        const overdue = age > 30 && (!tracked || retryOffset === null)
        const stalled = retryOffset !== null && retryOffset < -10
        expect(metrics(), 'scheduled checkout must not trigger an overdue alert').toMatchObject({
          ok: !overdue && !stalled,
          counts: { overdue: Number(overdue), stalled_retry: Number(stalled) },
        })
        expect((await adminQueue()).map(row => row.reference), 'payment queue must match retry state').toEqual(overdue || stalled ? [reference] : [])
      },
    ), { examples: [[31, 5, true], [20, -11, true], [31, null, true], [31, 5, false]] })
  })

  it('preserves old grants, revocations and audit history across the transaction migration', async () => {
    await migrate(true)
    const at = Date.parse('2026-01-03T00:00:00Z')
    expect(await readerLibrary(1, at)).toMatchObject([{ readable: true, endsAt: '2026-01-31T00:00:00.000Z' }])
    expect(await readerLibrary(2, at)).toMatchObject([{ readable: false, state: 'revoked' }])
    expect((await adminTransactions(['old-refunded'])).get('old-refunded')).toMatchObject({
      paymentIntent: null, refundId: null, revokedAt: '2026-01-02T00:00:00.000Z',
      events: [{ action: 'order.refund', detail: '历史退款' }],
    })
    await expect(startCheckout('old-paid')).rejects.toThrow()
    expect(airwallex.createSession).not.toHaveBeenCalled()
    expect(await adminQueue()).toEqual([])
    expect(db.prepare('SELECT * FROM revenue_entries').all()).toEqual([])
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })

  it('keeps status, channel operations and refund history scoped to the current buyer', async () => {
    await checkout()
    buyer = 2
    const lookup = () => status(new Request(`https://example.test/api/payments/status?orderNumber=${reference}`))
    const response = await lookup()
    expect(response.status).toBe(401)
    expect(response.headers.get('cache-control')).toContain('no-store')
    await expect(cancelOrder(reference)).rejects.toThrow()
    expect(airwallex.getSession).not.toHaveBeenCalled()
    expect(airwallex.cancelSession).not.toHaveBeenCalled()
    buyer = 1
    expect(await (await lookup()).json()).toMatchObject({ status: 'completed' })
    await requestRefund(reference, '申请退订')
    buyer = 2
    expect(await buyerReceipt(reference)).toBeNull()
    expect(await readerLibrary(2)).toEqual([])
    expect((await buyerRefunds([reference])).size).toBe(0)
    expect((await lookup()).status).toBe(401)
    expect(await readerLibrary(1)).toMatchObject([{ readable: true }])
  })

  it('blocks a new checkout without terms or an original share snapshot', async () => {
    await migrate()
    const input = { reference, buyerId: buyer, baseId: 7, versionId: 11, termDays: 30, consent: true }
    await expect(createOrder(input)).rejects.toThrow('订阅选项已变更')
    expect(db.prepare('SELECT id FROM orders').all()).toEqual([])
    db.exec(`DROP TRIGGER capture_order_share;
      INSERT INTO creator_terms(creator_id,actor_id,share_bps,reason) VALUES (3,4,7500,'新约定')`)
    await createOrder(input)
    await expect(startCheckout(reference)).rejects.toThrow('原单待人工核对')
    expect(airwallex.createSession).not.toHaveBeenCalled()
  })

  it('distinguishes a scheduled checkout from a stalled or untracked payment', async () => {
    await checkout()
    const report = () => businessReport([{ success: true, results: db.prepare(businessSql).all() }])
    db.exec("UPDATE payment_ledger SET started_at=datetime('now','-31 minutes')")
    expect.soft(report().ok).toBe(true)
    expect.soft(await adminQueue()).toEqual([])

    db.exec("UPDATE payment_ledger SET started_at=datetime('now','-20 minutes'),retry_at=0")
    expect(report().counts.stalled_retry).toBe(1)
    expect.soft(await adminQueue()).toMatchObject([{ reference }])

    db.exec("UPDATE payment_ledger SET started_at=datetime('now','-31 minutes'),retry_at=NULL")
    expect(report().counts.overdue).toBe(1)
    expect(await adminQueue()).toMatchObject([{ reference }])
    db.exec('UPDATE payment_ledger SET session_id=NULL,retry_at=(unixepoch()+300)*1000')
    expect(report().counts.overdue).toBe(1)
    expect(await adminQueue()).toMatchObject([{ reference }])
  })

  it('keeps an asynchronous failure visible until a final channel result is known', async () => {
    await checkout()
    vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('PENDING')
    await notify('evt_processing')
    expect(airwallex.getPaymentStatus).toHaveBeenCalledWith({ paymentIntent: 'int_pilot', amount: 990, reference })
    expect(await adminQueue()).toEqual([])
    await notify('evt_failed', 'payment_intent.payment_failed')
    await notify('evt_delayed')
    expect(await readerLibrary(1)).toEqual([])
    const [failure] = await adminQueue()
    expect(failure).toMatchObject({ reference, issue: expect.stringContaining('异步付款') })
    await reconcileOrder(reference)
    expect(await adminQueue()).toMatchObject([{ reference, issue: failure.issue }])
    expect(db.prepare('SELECT retry_at FROM payment_ledger').get()).toEqual({ retry_at: null })
    expect(await reconcileDuePayments()).toMatchObject({ processed: 0 })
    vi.mocked(airwallex.getPaymentStatus).mockResolvedValue('SUCCEEDED')
    await notify('evt_success', 'payment_intent.succeeded')
    await notify('evt_late_failure', 'payment_intent.payment_failed')
    expect(await adminQueue()).toEqual([])
    expect(counts()).toEqual({ grants: 1, revoked: 0, confirmations: 1, refunds: 0 })
  })

  it('recovers when the grant committed but the event receipt could not be saved', async () => {
    await checkout()
    db.exec(`CREATE TRIGGER interrupt BEFORE INSERT ON payment_events WHEN NEW.event_id='evt_commit'
      BEGIN SELECT RAISE(ABORT,'event unavailable'); END`)
    await expect(notify('evt_commit')).rejects.toThrow()
    expect(await buyerReceipt(reference)).toMatchObject({ status: 'paid' })
    expect(db.prepare("SELECT id FROM payment_events WHERE event_id='evt_commit'").get()).toBeUndefined()
    db.exec('DROP TRIGGER interrupt')
    await Promise.all([notify('evt_commit'), notify('evt_other'), reconcileOrder(reference)])
    await notify('evt_commit')
    expect(db.prepare("SELECT count(*) AS n FROM payment_events WHERE event_id='evt_commit'").get()).toEqual({ n: 1 })
    expect(counts()).toEqual({ grants: 1, revoked: 0, confirmations: 1, refunds: 0 })
    expect(await adminQueue()).toEqual([])
  })

  it('rolls back a failed revenue reversal and completes the original refund on the next scheduled check', async () => {
    await checkout()
    await notify('evt_paid')
    await approve()
    db.exec(`CREATE TRIGGER interrupt BEFORE INSERT ON revenue_entries WHEN NEW.kind='refund'
      BEGIN SELECT RAISE(ABORT,'revenue unavailable'); END`)
    await expect(notify('evt_refund', 'refund.accepted')).rejects.toThrow()
    expect(counts()).toEqual({ grants: 1, revoked: 0, confirmations: 1, refunds: 0 })
    expect(await readerLibrary(1)).toMatchObject([{ readable: true }])
    expect(db.prepare('SELECT refund_id,refund_status FROM payment_ledger').get())
      .toEqual({ refund_id: refund.id, refund_status: 'processing' })
    db.exec('DROP TRIGGER interrupt; UPDATE payment_ledger SET retry_at=0 WHERE retry_at IS NOT NULL')
    const checks = await Promise.all([reconcileDuePayments(), reconcileDuePayments()])
    expect(checks.map(check => check.resolved).sort()).toEqual([0, 1])
    await notify('evt_refund', 'refund.accepted')
    expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
    expect(await readerLibrary(1)).toMatchObject([{ readable: false }])
    expect(counts()).toEqual({ grants: 1, revoked: 1, confirmations: 1, refunds: 1 })
    expect(db.prepare('SELECT count(*) AS n,sum(gross) AS net FROM revenue_entries').get()).toEqual({ n: 2, net: 0 })
    expect(await adminQueue()).toEqual([])
  })

  it('finds an existing refund after timeout and matches both sides of the statement after an outage', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-01T08:00:00Z'))
    await checkout()
    await notify('evt_paid')
    vi.mocked(airwallex.createRefund).mockRejectedValueOnce(new Error('timeout'))
    await expect(approve()).rejects.toThrow()
    vi.setSystemTime(new Date('2026-01-02T08:00:00Z'))
    vi.mocked(airwallex.findRefund).mockResolvedValueOnce(refund)
    await reconcileOrder(reference)
    expect(airwallex.findRefund).toHaveBeenCalledWith({ paymentIntent: paid.paymentIntent, reference, amount: 990 })
    expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
    expect(await buyerReceipt(reference)).toMatchObject({ status: 'refunded', startsAt: null })

    vi.setSystemTime(new Date('2026-01-03T08:00:00Z'))
    vi.mocked(channelStatement.statementPage).mockRejectedValueOnce(new Error('offline'))
    const day = '2026-01-02'
    const outage = await runReconciliation(day)
    expect(outage.id).toBeTruthy()
    expect(await reconciliationReport(outage.id!, 1, false)).toMatchObject({ run: { pages: 0, summary: null } })
    function statement(date: string, reversed: boolean) {
      const iso = date + 'T08:00:00.000Z'
      const amount = reversed ? -9.9 : 9.7
      vi.mocked(channelStatement.statementPage)
        .mockResolvedValueOnce({ has_more: false, items: [{
          settlement_id: 'bat_1', currency: 'CNY', status: 'SETTLED', settled_at: iso, amount,
        }] })
        .mockResolvedValueOnce({ has_more: false, items: [{
          account_id: 'acct_test', settlement_batch_id: 'bat_1', settled_at: iso, created_at: iso,
          transaction_id: reversed ? 'ftx_r' : 'ftx_p', transaction_type: reversed ? 'Refund' : 'Payment',
          source_entity: reversed ? 'Refund' : 'Payment Attempt', source_id: reversed ? refund.id : 'att_1',
          payment_intent_id: paid.paymentIntent, order_id: reference, transaction_currency: 'CNY',
          transaction_amount: 9.9, settlement_currency: 'CNY', gross_amount: reversed ? -9.9 : 9.9,
          fees: reversed ? 0 : -0.2, taxes_on_fees: 0, net_amount: amount,
        }] })
    }
    const opened = '2026-01-01'
    statement(opened, false)
    const sale = await runReconciliation(opened)
    expect(sale.id).toBeTruthy()
    expect(await reconciliationReport(sale.id!, 1, false)).toMatchObject({
      run: { summary: { differences: 0, local: { payments: 990, refunds: 0, count: 1 },
        balances: [{ currency: 'cny', payments: 990, fees: 20, net: 970 }] } },
      items: [{ kind: 'payment', order: { reference, intent: paid.paymentIntent }, issues: [] }],
    })
    statement(day, true)
    const recovered = await runReconciliation(day)
    expect(recovered.id).toBeTruthy()
    expect(await reconciliationReport(recovered.id!, 1, false)).toMatchObject({
      run: { summary: { differences: 0, local: { payments: 0, refunds: -990, count: 1 } } },
      items: [{ kind: 'refund', order: { reference, refundId: refund.id }, issues: [] }],
    })
    expect(await reconciliationReport(outage.id!, 1, false)).toMatchObject({ run: { summary: null } })
    expect(counts()).toEqual({ grants: 1, revoked: 1, confirmations: 1, refunds: 1 })
  })

  it('stops retrying unknown refunds past the retry window and accepts a late confirmation once', async () => {
    await checkout()
    await syncBuyerPayment(reference)
    vi.mocked(airwallex.createRefund).mockRejectedValueOnce(new Error('timeout'))
    await expect(approve()).rejects.toThrow()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 24 * 3_600_000)
    await expect(reconcileOrder(reference)).rejects.toThrow('已超过安全重试时限')
    expect(airwallex.findRefund).toHaveBeenCalledWith({ paymentIntent: 'int_pilot', amount: 990, reference })
    expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
    expect(await readerLibrary(1)).toMatchObject([{ readable: true }])
    await notify('evt_refunded', 'refund.accepted')
    await notify('evt_created', 'refund.received')
    await notify('evt_paid_again')
    expect(await readerLibrary(1)).toMatchObject([{ readable: false }])
    expect(counts()).toEqual({ grants: 1, revoked: 1, confirmations: 1, refunds: 1 })
    expect(db.prepare('SELECT kind,gross,creator_amount,platform_amount FROM revenue_entries ORDER BY id').all()).toEqual([
      { kind: 'sale', gross: 990, creator_amount: 743, platform_amount: 247 },
      { kind: 'refund', gross: -990, creator_amount: -743, platform_amount: -247 },
    ])
    expect(airwallex.createRefund).toHaveBeenCalledTimes(1)
    expect(await adminQueue()).toEqual([])
  })
})
