import * as fc from 'fast-check'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Page from '@/app/(frontend)/admin/reconciliation/page'
import { reviewAction, runAction } from '@/app/(frontend)/admin/reconciliation/actions'
import { reconciliationReport, reviewDifference, runReconciliation } from '@/packages/reconciliation/report'
import { period } from '@/packages/reconciliation/report'
import { up } from '@/migrations/20261217_030000_reconciliation'
import { down, up as addProvider } from '@/migrations/20261218_050000_reconciliation'
import * as lookup from '@/migrations/20261226_020000_reconciliation'

const { requireRole, database } = vi.hoisted(() => ({ requireRole: vi.fn(), database: vi.fn() }))
vi.mock('@/packages/identity/session', () => ({ requireRole }))
vi.mock('@/packages/storage/server', () => ({ database }))
vi.mock('@/app/(frontend)/admin/actions', () => ({ governanceAction: vi.fn() }))
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: String.raw }))
vi.mock('next/navigation', () => ({ redirect: (path: string) => { throw new Error(path) } }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

let db: DatabaseSync
const readRows = vi.fn((sql: string, args: SQLInputValue[]) => db.prepare(sql).all(...args))
const send = vi.fn<typeof fetch>()
const day = '2024-02-29'
const start = '2024-02-28T16:00:00.000Z'
const last = '2024-02-29T15:59:59.999Z'
const end = '2024-02-29T16:00:00.000Z'
const reference = 'a'.repeat(32)
const settlement = { settlement_id: 'bat_1', status: 'SETTLED', settled_at: start, currency: 'CNY', amount: 9.5 }
const payment = {
  account_id: 'acct_test', settlement_batch_id: 'bat_1', transaction_id: 'ftx_1', transaction_type: 'Payment',
  created_at: start, settled_at: start, source_entity: 'Payment Attempt', source_id: 'att_1',
  payment_intent_id: 'int_1', order_id: reference, transaction_currency: 'CNY', transaction_amount: 9.9,
  settlement_currency: 'CNY', gross_amount: 9.9, fees: -0.39, taxes_on_fees: -0.01, net_amount: 9.5,
  customer_email: 'sensitive', metadata: { email: 'sensitive' },
}
const refund = {
  ...payment, transaction_id: 'ftx_2', transaction_type: 'Refund', source_entity: 'Refund', source_id: 'rfd_1',
  created_at: last, settled_at: last, gross_amount: -9.9, fees: 0, taxes_on_fees: 0, net_amount: -9.9,
}

function list(items: unknown[], has_more = false, page_after?: string) {
  send.mockResolvedValueOnce(Response.json({ items, has_more, page_after }))
}

function batch(items: unknown[], amount: number) {
  list([{ ...settlement, amount }])
  list(items)
}

function transactions() {
  return {
    orders: db.prepare('SELECT * FROM orders ORDER BY id').all(),
    ledger: db.prepare('SELECT * FROM payment_ledger ORDER BY reference').all(),
  }
}

async function run() {
  const { id } = await runReconciliation(day)
  if (!id) throw new Error('Missing batch')
  const report = await reconciliationReport(id, 1, false)
  if (!report?.run) throw new Error('Missing report')
  return report
}

function migration() {
  return { db: { run: (sql: string) => db.exec(sql), get: (sql: string) => db.prepare(sql).get() } } as unknown as Parameters<typeof up>[0]
}

beforeEach(async () => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    if (url === 'https://api.sandbox.airwallex.com/api/v1/authentication/login') {
      return Promise.resolve(Response.json({ token: 'offline', expires_at: new Date(Date.now() + 300_000).toISOString() }))
    }
    return send(url, init)
  })
  vi.stubEnv('OKB_LOCAL', '1')
  vi.stubEnv('OKB_ENV', 'local')
  vi.stubEnv('OKB_SANDBOX', '0')
  vi.stubEnv('OKB_SITE_URL', 'http://localhost:3000/')
  vi.stubEnv('AIRWALLEX_ENV', 'demo')
  vi.stubEnv('AIRWALLEX_CLIENT_ID', crypto.randomUUID())
  vi.stubEnv('AIRWALLEX_API_KEY', crypto.randomUUID())
  vi.stubEnv('AIRWALLEX_WEBHOOK_SECRET', crypto.randomUUID())
  vi.stubEnv('AIRWALLEX_ACCOUNT_ID', 'acct_test')
  vi.stubEnv('AIRWALLEX_SETTLEMENT_CURRENCIES', 'CNY')
  requireRole.mockResolvedValue({ id: 7 })
  db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, role TEXT, disabled INTEGER);
    INSERT INTO users VALUES (7,'admin',0);
    CREATE TABLE orders(id INTEGER PRIMARY KEY,reference TEXT UNIQUE,amount INTEGER,status TEXT,provider TEXT,paid_at TEXT,updated_at TEXT);
    CREATE INDEX orders_updated_at_idx ON orders(updated_at);
    CREATE TABLE payment_ledger(reference TEXT PRIMARY KEY,payment_intent TEXT UNIQUE,refund_id TEXT UNIQUE,refund_status TEXT,updated_at TEXT,channel_scope TEXT);
    CREATE INDEX ledger_queue ON payment_ledger(refund_status,updated_at);
    INSERT INTO orders VALUES (1,'${reference}',990,'refunded','airwallex','${start}','${last}'),
      (2,'sandbox',99,'paid','sandbox','${start}','${start}'),(3,'later',88,'paid','airwallex','${end}','${end}'),
      (4,'stripe',77,'paid','stripe','${start}','${start}'),(5,'other',66,'paid','airwallex','${start}','${start}'),
      (6,'live',55,'paid','airwallex','${start}','${start}');
    INSERT INTO payment_ledger VALUES ('${reference}','int_1','rfd_1','succeeded','${end}','demo:acct_test'),
      ('other','int_2',NULL,NULL,NULL,'demo:acct_other'),('live','int_3',NULL,NULL,NULL,'prod:acct_test'),
      ('later','int_4',NULL,NULL,NULL,'demo:acct_test'),('stripe','pi_5',NULL,NULL,NULL,'demo:acct_test'),
      ('sandbox','fake',NULL,NULL,NULL,'demo:acct_test');`)
  await up(migration())
  await addProvider(migration())
  await lookup.up(migration())
  database.mockResolvedValue({
    prepare: (sql: string) => ({ bind: (...args: SQLInputValue[]) => ({
      run: () => ({ meta: db.prepare(sql).run(...args) }),
      all: () => ({ results: readRows(sql, args) }),
      first: () => db.prepare(sql).get(...args),
    }) }),
    batch(statements: { run: () => unknown }[]) {
      db.exec('SAVEPOINT batch')
      try {
        const result = statements.map(statement => statement.run())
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
  vi.unstubAllGlobals()
})

describe('Airwallex daily reconciliation', () => {
  it('checks one Beijing settlement day with page numbers, record cursors and signed fees and taxes', async () => {
    list([{ ...settlement, amount: -0.4 }], true)
    list([payment], true, 'opaque+/=')
    list([refund])
    list([])
    const { run: result, items } = await run()
    expect(send).toHaveBeenCalledTimes(4)
    for (const [i, [url, init]] of send.mock.calls.entries()) {
      const request = new URL(String(url))
      const listing = i === 0 || i === 3
      expect(request.origin + request.pathname).toBe('https://api.sandbox.airwallex.com/api/v1/pa/' +
        (listing ? 'financial/settlements' : 'settlement_records'))
      expect(Object.fromEntries(request.searchParams)).toEqual(listing ? {
        from_settled_at: start, to_settled_at: last, status: 'SETTLED', currency: 'CNY', page_size: '100', page_num: i ? '1' : '0',
      } : { settlement_id: 'bat_1', page_size: '50', ...(i === 2 ? { page: 'opaque+/=' } : {}) })
      expect(init).toMatchObject({ method: 'GET', cache: 'no-store', redirect: 'error', signal: expect.any(AbortSignal) })
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer offline')
    }
    expect(result).toMatchObject({ day, provider: 'airwallex', mode: 'test', pages: 4, actor: 7, summary: {
      differences: 0, count: 2, transactions: 2, currencies: ['CNY'], local: { payments: 990, refunds: -990, count: 2 },
      balances: [{ currency: 'cny', payments: 990, refunds: -990, fees: 39, taxes: 1, net: -40, other: 0 }],
    } })
    expect(items?.map(row => row.kind)).toEqual(['payment', 'refund'])
    expect(JSON.stringify(items)).not.toMatch(/sensitive|sandbox|later|acct_test/)
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ run: result!.id }) }))
    expect(html).toContain('手续费 39 · 税费 1 · 净额 -40')
    expect(html).toContain('空中云汇 测试账单')
    expect(html).not.toContain('保存并关闭差异')
    expect(await reviewDifference(result!.id, items![0].id, 'no')).toBe(false)
  })

  it('checks each configured currency, separates FX and flags duplicates and non-order movements', async () => {
    vi.stubEnv('AIRWALLEX_SETTLEMENT_CURRENCIES', 'CNY, JPY')
    batch([payment, payment, { ...refund, source_id: 'rfd_other', order_id: null, payment_intent_id: 'int_unknown' },
      { ...refund, transaction_type: 'Payment Reserve Hold', transaction_id: 'ftx_hold' }], -10.3)
    list([{ ...settlement, settlement_id: 'bat_2', amount: 134, currency: 'JPY' }])
    list([{ ...payment, settlement_batch_id: 'bat_2', transaction_id: 'ftx_again', settlement_currency: 'JPY',
      gross_amount: 145, fees: -10, taxes_on_fees: 0, net_amount: 134, transaction_currency: 'EUR',
      transaction_amount: 9.99, payment_intent_id: 'int_2' }])
    const { run: result, items } = await run()
    expect(new URL(String(send.mock.calls[2][0])).searchParams.get('currency')).toBe('JPY')
    expect(result?.summary).toMatchObject({ differences: 5, transactions: 4, count: 5,
      balances: [{ currency: 'cny', payments: 990, refunds: -990, other: -990, fees: 39, taxes: 1, net: -1030 },
        { currency: 'jpy', payments: 145, fees: 10, net: 134 }],
    })
    expect(items?.[0].issues).toEqual(['账单流水号重复，已去重', '同一订单多笔支付'])
    expect(items?.[1].issues).toContain('本地未找到对应商户的空中云汇订单')
    expect(items?.[2].issues).toContain('其他资金变动，需人工核实')
    expect(items?.[3].issues).toEqual(expect.arrayContaining(['毛额扣除手续费和税费后与净额不符', '支付编号缺失或不符',
      '原交易币种与人民币不符', '原交易金额与订单不符', '结算币种不同，需核实换汇']))
    expect(items?.[4].issues).toEqual(['当日结算未见本地退款'])
  })

  it('selects exactly the half-open payment and effective refund dates in order ID order, even after index rollback', async () => {
    db.exec(`INSERT INTO orders VALUES
      (7,'ledger',10,'paid','airwallex',NULL,'${end}'),
      (8,'confirmed',20,'refunded','airwallex','${end}','${start}'),
      (9,'shadowed',30,'refunded','airwallex','${end}','${end}'),
      (10,'final',40,'paid','airwallex','${last}','${last}'),
      (11,'outside',50,'paid','airwallex','2024-02-28T15:59:59.999Z','${start}');
      INSERT INTO payment_ledger VALUES
      ('ledger',NULL,NULL,'succeeded','${start}','demo:acct_test'),
      ('confirmed',NULL,NULL,'failed','${end}','demo:acct_test'),
      ('shadowed',NULL,NULL,'succeeded','${last}','demo:acct_test'),
      ('final',NULL,NULL,NULL,NULL,'demo:acct_test'),
      ('outside',NULL,NULL,'succeeded','${end}','demo:acct_test')`)
    list([])
    const indexed = await run()
    // The comparison also filters dates, so check for extra rows before that filter.
    expect(readRows).toHaveReturnedWith([
      expect.objectContaining({ reference, refundedAt: last }),
      expect.objectContaining({ reference: 'ledger', refundedAt: start }),
      expect.objectContaining({ reference: 'confirmed', refundedAt: start }),
      expect.objectContaining({ reference: 'final', refundedAt: null }),
    ])
    expect(indexed.run.summary?.local).toEqual({ count: 5, payments: 1030, refunds: -1020 })
    expect(indexed.items?.map(row => [row.order?.reference, row.kind])).toEqual([
      [reference, 'payment'], [reference, 'refund'], ['ledger', 'refund'], ['confirmed', 'refund'], ['final', 'payment'],
    ])
    const lookupIndexes = () => db.prepare(`SELECT name FROM sqlite_schema WHERE name IN
      ('orders_paid_at_idx','ledger_payment_intent_idx','ledger_refund_id_idx') ORDER BY name`).all()
    expect(lookupIndexes()).toEqual([
      { name: 'ledger_payment_intent_idx' }, { name: 'ledger_refund_id_idx' }, { name: 'orders_paid_at_idx' },
    ])
    await lookup.down(migration())
    expect(lookupIndexes()).toEqual([])
    list([])
    const rolledBack = await run()
    expect(rolledBack.run.summary).toEqual(indexed.run.summary)
    const snapshots = (id: string) => db.prepare('SELECT difference,snapshot FROM reconciliation_items WHERE run_id=? ORDER BY id').all(id)
    expect(snapshots(rolledBack.run.id)).toEqual(snapshots(indexed.run.id))
    await lookup.up(migration())
  })

  it('matches each cross-day key independently, deduplicates overlaps and scopes every match to the provider and merchant', async () => {
    const both = 'b'.repeat(32)
    db.exec(`UPDATE orders SET paid_at='${end}',updated_at='${end}' WHERE id=1;
      INSERT INTO orders VALUES (7,'refund-only',990,'refunded','airwallex','${end}','${end}'),
        (8,'${both}',990,'refunded','airwallex','${start}','${last}');
      INSERT INTO payment_ledger VALUES ('refund-only',NULL,'rfd_only','succeeded','${end}','demo:acct_test'),
        ('${both}','int_b','rfd_b','succeeded','${last}','demo:acct_test')`)
    batch([
      { ...payment, payment_intent_id: null },
      ...['int_4', 'int_2', 'int_3', 'pi_5'].map(id => ({ ...payment, transaction_id: `ftx_${id}`, order_id: null, payment_intent_id: id })),
      { ...refund, order_id: null, payment_intent_id: null, source_id: 'rfd_only' },
      { ...payment, transaction_id: 'ftx_b', order_id: both, payment_intent_id: 'int_b', source_id: 'att_b' },
      { ...refund, transaction_id: 'ftx_r', order_id: both, payment_intent_id: 'int_b', source_id: 'rfd_b' },
    ], 37.2)
    const result = await run()
    expect(result.run.summary).toMatchObject({ count: 8, differences: 6, local: { payments: 990, refunds: -990, count: 2 } })
    expect(result.items?.map(item => item.order?.reference)).toEqual([
      reference, 'later', undefined, undefined, undefined, 'refund-only', both, both,
    ])
  })

  it('waits for the last page before reading orders and persists no partial results on a dropped connection', async () => {
    list([{ ...settlement, amount: -0.4 }])
    list([payment], true, 'next')
    let reply!: (response: Response) => void
    send.mockReturnValueOnce(new Promise(resolve => { reply = resolve }))
    const pending = run()
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(3))
    expect(readRows).not.toHaveBeenCalled()
    expect(db.prepare('SELECT id FROM reconciliation_runs').all()).toEqual([])
    reply(Response.json({ items: [refund], has_more: false }))
    const complete = await pending
    expect(complete.run.summary).toMatchObject({ count: 2, differences: 0 })
    list([{ ...settlement, amount: -0.4 }])
    list([payment], true, 'next')
    send.mockRejectedValueOnce(new TypeError('connection reset'))
    const failed = await run()
    expect(failed.run).toMatchObject({ pages: 0, summary: null })
    expect(failed.items).toEqual([])
    expect((await reconciliationReport(complete.run.id, 1, false))?.items).toEqual(complete.items)
  })

  it('checks the refund ID, source, sign and original payment across settlement days', async () => {
    db.exec(`UPDATE orders SET paid_at='${end}',updated_at='${end}' WHERE id=1`)
    batch([payment, { ...refund, gross_amount: 9.9, net_amount: 9.9, source_id: 'rfd_other',
      source_entity: 'Dispute', payment_intent_id: 'int_wrong' }], 19.4)
    const { items, run: result } = await run()
    expect(result?.summary?.local.count).toBe(0)
    expect(items?.[0].issues).toEqual(['本地确认与渠道结算跨日'])
    expect(items?.[1].issues).toEqual(expect.arrayContaining(['账单金额与原交易不符', '渠道来源信息缺失或类型不符',
      '支付编号缺失或不符', '退款编号缺失或不符', '本地确认与渠道结算跨日']))
  })

  it('does not infer missing original amounts, currency, order number or source from the local order', async () => {
    batch([{ ...payment, transaction_amount: null, source_id: null, transaction_currency: null, order_id: 'invalid' }], 9.5)
    expect((await run()).items?.[0].issues).toEqual(expect.arrayContaining([
      '渠道来源信息缺失或类型不符', '原交易币种与人民币不符', '渠道订单号缺失或不符', '原交易金额与订单不符',
    ]))
  })

  it('fails closed on interrupted pages, empty records, repeated cursors, unexpected scope or unknown money', async () => {
    async function failed() {
      const report = await run()
      expect(report.run).toMatchObject({ provider: 'airwallex', summary: null, pages: 0 })
      expect(report.items).toEqual([])
      expect(JSON.stringify(report)).not.toContain('sensitive')
    }
    list([settlement])
    list([payment], true, 'next')
    send.mockResolvedValueOnce(new Response('sensitive', { status: 429 }))
    await failed()
    list([settlement])
    list([payment], true, 'same')
    list([payment], true, 'same')
    await failed()
    list([settlement])
    list([payment], true)
    await failed()
    list([], true)
    await failed()
    list([settlement, settlement])
    list([payment])
    await failed()
    list([{ ...settlement, status: 'PENDING' }])
    await failed()
    batch([], 0)
    await failed()
    batch([payment], 9.51)
    await failed()
    batch([payment, { ...payment, source_id: 'different' }], 9.5)
    await failed()
    for (const patch of [{ account_id: 'acct_other' }, { settled_at: end }, { settlement_batch_id: 'bat_other' },
      { settlement_currency: 'USD' }, { fees: undefined }, { taxes_on_fees: null }, { net_amount: null }, { fees: -0.001 }]) {
      batch([{ ...payment, ...patch }], 9.5)
      await failed()
    }
    vi.stubEnv('AIRWALLEX_SETTLEMENT_CURRENCIES', 'CNY,USD')
    batch([payment], 9.5)
    send.mockRejectedValueOnce(new Error('sensitive'))
    await failed()
  })

  it('keeps pre-migration Stripe snapshots, mixed history and original labels even when payment is disabled', async () => {
    await down(migration())
    const summary = { local: { count: 0, payments: 0, refunds: 0 }, differences: 0, transactions: 1,
      balances: [{ currency: 'cny', payments: 0, refunds: 0, fees: 0, other: -50, net: -50 }] }
    db.prepare("INSERT INTO reconciliation_runs(id,day,mode,actor_id,pages,summary) VALUES ('old',?,'live',7,1,?)")
      .run(day, JSON.stringify(summary))
    db.prepare("INSERT INTO reconciliation_items(run_id,difference,snapshot) VALUES ('old',0,?)")
      .run(JSON.stringify({ kind: 'other', issues: [], entry: { id: 'txn_old', type: 'payout', created: 1,
        status: 'available', currency: 'cny', amount: -50, fee: 0, net: -50 } }))
    await addProvider(migration())
    list([])
    await run()
    await expect(down(migration())).rejects.toThrow('不能移除渠道标签')
    vi.stubEnv('OKB_SANDBOX', '1')
    expect((await reconciliationReport('', 1, false))?.history?.map(row => row.provider)).toEqual(['airwallex', 'stripe'])
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ run: 'old' }) }))
    expect(html).toContain('Stripe 正式账单')
    expect(html).toContain('txn_old')
    expect(html).toContain('手续费 0 · 净额 -50')
    expect(html).not.toContain('税费')
  })

  it('uses settlement time even when creation was earlier and checks the next midnight in Beijing', async () => {
    const before = '2024-02-28T15:00:00Z'
    const midnight = '2024-02-29T00:00:00+0800'
    list([{ ...settlement, settled_at: day }])
    list([{ ...payment, settled_at: midnight, created_at: before }])
    expect((await run()).items?.find(row => row.kind === 'payment')).toMatchObject({
      issues: [], entry: { created: Date.parse(before) / 1000, settledAt: Date.parse(start) / 1000 },
    })
    list([{ ...settlement, settled_at: '2024-03-01T00:00:00+08:00' }])
    expect((await run()).run?.summary).toBeNull()
  })

  it('retains a manual check when identifiers are malformed on both sides or a local refund is pending', async () => {
    db.prepare("UPDATE payment_ledger SET payment_intent='broken', refund_status='processing' WHERE reference=?").run(reference)
    batch([{ ...payment, payment_intent_id: 'broken' }, { ...refund, payment_intent_id: 'broken' }], -0.4)
    const { items } = await run()
    expect(items?.[0].issues).toContain('渠道来源信息缺失或类型不符')
    expect(items?.[1].issues).toContain('本地退款未确认')
  })

  it('caps all pages together and never stores a partial statement when more pages remain', async () => {
    list([settlement])
    for (let i = 1; i < 50; i++) list([{ ...payment, transaction_id: `ftx_${i}` }], true, String(i))
    const report = await run()
    expect(send).toHaveBeenCalledTimes(50)
    expect(report.run?.summary).toBeNull()
    expect(report.items).toEqual([])
  })

  it('requires explicit, unique settlement currencies', async () => {
    for (const codes of [undefined, 'CNY,CNY', 'CN', 'CNY,']) {
      vi.stubEnv('AIRWALLEX_SETTLEMENT_CURRENCIES', codes)
      expect(await runReconciliation(day)).toEqual({ error: 'invalid' })
    }
    expect(send).not.toHaveBeenCalled()
  })

  it('rejects invalid dates, sandbox configuration, missing permission and disabled administrators', async () => {
    expect(period('2023-02-29')).toBeNull()
    expect(period('2099-12-31')).toBeNull()
    expect(await runReconciliation('2024-2-1')).toEqual({ error: 'invalid' })
    vi.stubEnv('OKB_SANDBOX', '1')
    expect(await runReconciliation(day)).toEqual({ error: 'invalid' })
    requireRole.mockRejectedValue(new Error('forbidden'))
    await expect(runAction(new FormData())).rejects.toThrow('forbidden')
    await expect(reviewAction(new FormData())).rejects.toThrow('forbidden')
    await expect(reconciliationReport('', 1, false)).rejects.toThrow('forbidden')
    expect(database).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    requireRole.mockResolvedValue({ id: 7 })
    vi.stubEnv('OKB_SANDBOX', '0')
    db.exec('UPDATE users SET disabled=1')
    list([])
    expect(await runReconciliation(day)).toEqual({ error: 'failed' })
    expect(db.prepare('SELECT * FROM reconciliation_runs').all()).toHaveLength(0)
  })

  it('checks the submitted day in the admin action and links to the saved batch', async () => {
    const form = new FormData()
    form.set('day', '2099-01-01')
    await expect(runAction(form)).rejects.toThrow('result=invalid')
    expect(send).not.toHaveBeenCalled()
    form.set('day', day)
    batch([payment, refund], -0.4)
    await expect(runAction(form)).rejects.toThrow('/admin/reconciliation?run=')
    expect((await reconciliationReport('', 1, false))?.history?.[0]).toMatchObject({
      provider: 'airwallex', day, summary: { differences: 0 },
    })
  })

  it('[L32] repeated statement imports and reviews leave all transaction columns intact', async () => {
    await fc.assert(fc.asyncProperty(
      fc.integer({ min: 1, max: 100_000 }),
      fc.array(fc.constantFrom('missing', 'both', 'payment', 'refund'), { minLength: 2, maxLength: 5 }),
      async (amount, statements) => {
        send.mockReset()
        db.exec('SAVEPOINT sample')
        try {
          db.prepare('UPDATE orders SET amount=? WHERE id=1').run(amount)
          const before = transactions()
          const ids = new Set<string>()
          for (const state of statements) {
            if (state === 'missing') list([])
            else if (state === 'both') batch([payment, refund], -0.4)
            else if (state === 'payment') batch([payment], 9.5)
            else batch([refund], -9.9)
            const { run: result, items } = await run()
            expect(result!.summary).not.toBeNull()
            expect(ids.has(result!.id)).toBe(false)
            ids.add(result!.id)
            expect(transactions(), 'statement import must preserve transaction rows').toEqual(before)
            const difference = items!.find(item => item.issues.length > 0)
            if (difference) {
              expect(await reviewDifference(result!.id, difference.id, 'reviewed')).toBe(true)
              expect(await reviewDifference(result!.id, difference.id, 'duplicate')).toBe(false)
              expect(transactions()).toEqual(before)
            }
          }
        } finally {
          db.exec('ROLLBACK TO sample; RELEASE sample')
        }
      },
    ), { numRuns: 24 })
  }, 20_000)

  it('keeps repeat runs separate, closes an actual discrepancy once and preserves the original snapshot', async () => {
    const before = transactions()
    list([])
    const original = await run()
    expect(transactions()).toEqual(before)
    const id = original.run!.id
    const item = original.items![0].id
    expect(original.items![0].issues).toEqual(['当日结算未见本地支付'])
    batch([payment, refund], -0.4)
    const next = await run()
    expect(await reviewDifference(next.run!.id, item, 'wrong batch')).toBe(false)
    expect(await reviewDifference(id, item, ' '.repeat(10))).toBe(false)
    expect(await reviewDifference(id, item, 'a'.repeat(501))).toBe(false)
    const form = new FormData()
    form.set('run', id)
    form.set('item', String(item))
    form.set('note', ' 已核实跨日 ')
    await expect(reviewAction(form)).rejects.toThrow('result=saved')
    expect(await reviewDifference(id, item, 'second')).toBe(false)
    expect(transactions()).toEqual(before)
    db.exec('DELETE FROM payment_ledger')
    const report = await reconciliationReport(id, 1, false)
    expect(report?.items?.[0]).toMatchObject({ note: '已核实跨日', actor: 7, order: { intent: 'int_1' } })
    expect((await reconciliationReport(id, 1, true))?.items).toHaveLength(1)
    expect((await reconciliationReport('', 1, false))?.history?.map(row => row.reviewed)).toEqual([0, 1])
    expect(() => db.exec('DELETE FROM reconciliation_items')).toThrow('Immutable')
    expect(() => db.exec("UPDATE reconciliation_reviews SET note='changed'")).toThrow('Immutable')
  })

  it('paginates differences and rolls back the whole run if a detail insert fails', async () => {
    batch(Array.from({ length: 16 }, (_, i) => ({ ...payment, transaction_id: `ftx_${i}` })), 152)
    const report = await run()
    expect(report.more).toBe(true)
    expect(report.items).toHaveLength(15)
    expect((await reconciliationReport(report.run!.id, 2, true))?.items).toHaveLength(2)
    db.exec("CREATE TRIGGER reject_row BEFORE INSERT ON reconciliation_items BEGIN SELECT RAISE(ABORT,'reject'); END")
    batch([payment], 9.5)
    expect(await runReconciliation(day)).toEqual({ error: 'failed' })
    expect((await reconciliationReport('', 1, false))?.history).toHaveLength(1)
  })
})
