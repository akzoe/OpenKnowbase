import * as fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { adminStatement, myStatement, parseShare, recordSettlement, setTerms } from '@/packages/earnings/statement'
import { migrations } from '@/migrations'

let db: D1Database
let dispose: () => Promise<void>
let actor = 4
const recent = Number.MAX_SAFE_INTEGER
vi.mock('@/packages/identity/session', () => ({ requireRole: async (role: string) => {
  const current = await db.prepare('SELECT role FROM users WHERE id=? AND disabled=0').bind(actor).first('role')
  if (current !== role) throw Error('角色不符')
  return { id: actor }
} }))
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: (parts: TemplateStringsArray) => parts.join('') }))
vi.mock('@/packages/storage/server', () => ({ database: async () => db }))

function run(sql: string) {
  return db.prepare(sql).run()
}

function order(id: number, provider = 'airwallex', status = 'pending', amount = 999, base = 7, version = 11) {
  return db.prepare(`INSERT INTO orders(id,reference,buyer_id,base_id,version_id,title,term_days,amount,status,provider)
    VALUES (?, ?, 1,?,?,'订阅',30,?,?,?)`).bind(id, `order-${id}`, base, version, amount, status, provider).run()
}

beforeEach(async () => {
  const proxy = await getPlatformProxy<{ D1: D1Database }>({ persist: false, remoteBindings: false, envFiles: [] })
  db = proxy.env.D1
  dispose = proxy.dispose
  vi.stubEnv('OKB_ENV', 'production')
  vi.stubEnv('OKB_LOCAL', '')
  actor = 4
  for (const migration of migrations) {
    const statements: D1PreparedStatement[] = []
    const enqueue = (sql: string) => { statements.push(db.prepare(sql)) }
    await migration.up({ db: { run: enqueue } } as unknown as Parameters<typeof migration.up>[0])
    if (statements.length) await db.batch(statements)
  }
  await run(`INSERT INTO users(id,email,role) VALUES (1,'reader@test.invalid','reader'),(2,'other@test.invalid','creator'),
    (3,'author@test.invalid','creator'),(4,'admin@test.invalid','admin')`)
  await run(`INSERT INTO knowledge_bases(id,title,description,category,price30,price365,creator_id,sale_status)
    VALUES(7,'测试','简介','阅读',999,8888,3,'active')`)
  await run(`INSERT INTO product_versions(id,base_id,title,description,category,price30,price365,status)
    VALUES(11,7,'测试','简介','阅读',999,8888,'approved')`)
}, 30000)

afterEach(async () => {
  vi.unstubAllEnvs()
  await dispose?.()
})

describe('试运营邀请与结算', () => {
  it('校验比例和邀请版本，提交申请后冻结约定', async () => {
    for (const v of ['', '-1', '100.01', '1e1', '12.345', '1%', '01']) expect(parseShare(v)).toBeNull()
    expect(['0', '33.33', '100.0'].map(parseShare)).toEqual([0, 3333, 10000])
    expect(await setTerms(4, 0, '75', '不可邀请管理员')).toBe(false)
    await run('UPDATE users SET creator_requested=1 WHERE id=1')
    expect(await setTerms(1, 0, '75', '旧申请尚未确认')).toBe(false)
    await run('UPDATE users SET creator_requested=0 WHERE id=1')
    expect(await setTerms(1, 0, '75', '首份协议')).toBe(true)
    expect(await setTerms(1, 0, '90', '旧表单')).toBe(false)
    await run('UPDATE users SET creator_requested=1 WHERE id=1')
    expect(await setTerms(1, 1, '90', '审核中')).toBe(false)
    expect((await db.prepare('SELECT action FROM audit_events').all()).results).toEqual([{ action: 'creator.terms' }])
    actor = 1
    await expect(setTerms(1, 1, '100', '自行更改')).rejects.toThrow('角色不符')
  }, 30_000)

  it('按下单时比例分账，隔离作者及模拟流水，冲销后保留历史', async () => {
    await expect(order(1)).rejects.toThrow()
    await order(1, 'sandbox')
    await setTerms(3, 0, '50', '首份协议')
    await order(2)
    await setTerms(3, 1, '10', '新协议')
    await order(3)
    await run("UPDATE orders SET status='paid'")
    await run("UPDATE orders SET status='paid'")
    actor = 3
    const live = await myStatement(recent)
    expect(live.totals).toMatchObject({ earned: 600, gross: 1998, platform: 1398 })
    expect(live.entries.map(r => [r.reference, r.bps, r.creatorAmount])).toEqual([
      ['order-3', 1000, 100], ['order-2', 5000, 500],
    ])
    vi.stubEnv('OKB_ENV', 'local')
    vi.stubEnv('OKB_LOCAL', '1')
    vi.stubEnv('OKB_SANDBOX', '1')
    expect((await myStatement(recent)).totals.earned).toBe(799)
    vi.stubEnv('OKB_ENV', 'production')
    vi.stubEnv('OKB_LOCAL', '')
    await expect(adminStatement(2, recent)).rejects.toThrow('角色不符')
    actor = 2
    expect((await myStatement(recent)).entries).toEqual([])
    actor = 4
    const { throughEntry } = live.totals
    expect(await recordSettlement(3, throughEntry, 600, 'bank_0001')).toBe(true)
    await run("UPDATE orders SET status='refunded' WHERE id=2")
    const report = await adminStatement(3, recent)
    expect(report?.totals).toMatchObject({ earned: 100, paid: 600, gross: 999 })
    expect(report?.receipts).toEqual([{ id: 1, receipt: 'bank_0001' }])
    actor = 3
    expect(JSON.stringify(await myStatement(recent))).not.toContain('bank_0001')
    expect(report?.entries[0]).toMatchObject({ kind: 'refund', gross: -999, creatorAmount: -500, platformAmount: -499 })
    for (const table of ['creator_terms', 'order_shares', 'revenue_entries', 'creator_settlements']) {
      await expect(run(`DELETE FROM ${table}`)).rejects.toThrow(/Immutable/)
    }
  }, 30_000)

  it('按分四舍五入，结算后退款由后续销售抵扣，余额转正后才能再次结算', async () => {
    await setTerms(3, 0, '75', '首份协议')
    await order(1, 'airwallex', 'pending', 990)
    await run("UPDATE orders SET status='paid' WHERE id=1")
    expect((await adminStatement(3, recent))?.totals).toMatchObject({ gross: 990, earned: 743, platform: 247 })
    expect(await recordSettlement(3, 1, 743, 'bank_0001')).toBe(true)
    await run("UPDATE orders SET status='refunded' WHERE id=1")
    expect((await adminStatement(3, recent))?.entries[0]).toMatchObject({
      kind: 'refund', gross: -990, creatorAmount: -743, platformAmount: -247,
    })

    await setTerms(3, 1, '50', '新协议')
    await order(2)
    await run("UPDATE orders SET status='paid' WHERE id=2")
    expect(await recordSettlement(3, 3, 500, 'bank_0002')).toBe(false)
    await order(3)
    await run("UPDATE orders SET status='paid' WHERE id=3")
    expect(await recordSettlement(3, 4, 1000, 'bank_0002')).toBe(false)
    expect(await recordSettlement(3, 4, 257, 'bank_0002')).toBe(true)
    expect((await adminStatement(3, recent))?.totals).toMatchObject({ earned: 1000, paid: 1000 })
  }, 30_000)

  it('[L11][L32] 审计触发器不改变成功回执，结算后退款只允许支付抵扣后的余额', async () => {
    // Append-only tables cannot be reset. Give each run (including shrinks) its own ledger.
    let nextCreator = 100
    await fc.assert(fc.asyncProperty(
      fc.integer({ min: 100, max: 100_000 }),
      fc.integer({ min: 500, max: 10_000 }),
      fc.integer({ min: 1, max: 10_000 }),
      async (amount, bps, surplus) => {
        const creator = nextCreator++
        const first = creator * 3
        const share = Math.round(amount * bps / 10_000)
        const rate = (bps / 100).toFixed(2)
        await db.batch([
          db.prepare("INSERT INTO users(id,email,role) VALUES (?,?,'creator')")
            .bind(creator, `author-${creator}@test.invalid`),
          db.prepare(`INSERT INTO knowledge_bases(id,title,description,category,price30,price365,creator_id,sale_status)
            VALUES (?,'测试','简介','阅读',999,8888,?,'active')`).bind(creator, creator),
          db.prepare(`INSERT INTO product_versions(id,base_id,title,description,category,price30,price365,status)
            VALUES (?,?,'测试','简介','阅读',999,8888,'approved')`).bind(creator, creator),
        ])
        const sale = async (id: number, price: number) => {
          await order(id, 'airwallex', 'pending', price, creator, creator)
          await db.prepare("UPDATE orders SET status='paid' WHERE id=?").bind(id).run()
        }

        expect(await setTerms(creator, 0, rate, '首次约定'), 'audited terms insert must report success').toBe(true)
        expect(await setTerms(creator, 0, rate, '过期表单')).toBe(false)
        await sale(first, amount)
        const statement = await adminStatement(creator, recent)
        expect(statement?.totals).toMatchObject({ gross: amount, earned: share, platform: amount - share })
        const through = statement!.totals.throughEntry
        const settle = () => recordSettlement(creator, through, share, `first_${creator}`)
        expect((await Promise.all([settle(), settle()])).sort(), 'exactly one audited settlement must succeed').toEqual([false, true])

        expect(await setTerms(creator, statement!.terms!.id, '100', '新约定')).toBe(true)
        await db.prepare("UPDATE orders SET status='refunded' WHERE id=?").bind(first).run()
        await sale(first + 1, share - 1)
        const receipt = `next_${creator}`
        expect(await recordSettlement(creator, through + 2, share - 1, receipt), 'refund must offset prior settlement').toBe(false)
        await sale(first + 2, surplus + 1)
        expect(await recordSettlement(creator, through + 3, share + surplus, receipt)).toBe(false)
        expect(await recordSettlement(creator, through + 3, surplus, receipt)).toBe(true)
        const final = await adminStatement(creator, recent)
        expect(final?.totals).toMatchObject({ earned: share + surplus, paid: share + surplus })
        expect(final?.entries.find(row => row.kind === 'refund')).toMatchObject({
          gross: -amount, creatorAmount: -share, platformAmount: share - amount,
        })
        const audit = await db.prepare('SELECT action FROM audit_events WHERE target=? ORDER BY id')
          .bind(`user:${creator}`).all<{ action: string }>()
        expect(audit.results.map(row => row.action)).toEqual([
          'creator.terms', 'creator.settlement', 'creator.terms', 'creator.settlement',
        ])
      },
    ), { numRuns: 12, examples: [[99985, 9993, 1442]] })
  }, 90_000)

  it('切换渠道后保留旧账和付款凭证，只结算新增余额', async () => {
    const migration = migrations.find(m => m.name === '20261218_040000_channel')!
    const args = { db: { run } } as unknown as Parameters<typeof migration.up>[0]
    await migration.down(args as unknown as Parameters<typeof migration.down>[0])
    await setTerms(3, 0, '50', '首份协议')
    await order(1, 'stripe')
    await run("UPDATE orders SET status='paid' WHERE id=1")
    await run("INSERT INTO creator_settlements(creator_id,actor_id,through_entry,amount,receipt) VALUES(3,4,1,500,'old_bank')")
    await order(2, 'stripe')
    await run("INSERT INTO payment_ledger(reference,retry_at) VALUES('order-2',123)")
    await migration.up(args)
    expect(await db.prepare("SELECT retry_at,issue FROM payment_ledger WHERE reference='order-2'").first())
      .toMatchObject({ retry_at: null, issue: expect.stringContaining('旧渠道') })
    await order(3)
    await run("UPDATE orders SET status='paid' WHERE id=3")
    const report = await adminStatement(3, recent)
    expect(report?.totals).toMatchObject({ earned: 1000, paid: 500 })
    expect(report?.entries.map(e => e.provider)).toEqual(['airwallex', 'stripe'])
    expect(await recordSettlement(3, 2, 1000, 'new_bank')).toBe(false)
    expect(await recordSettlement(3, 2, 500, 'new_bank')).toBe(true)
  }, 30_000)

  it('拦截测试环境、退款中、重复凭证、并发登记及过期余额', async () => {
    await setTerms(3, 0, '100', '协议')
    await order(1)
    await run("UPDATE orders SET status='paid'")
    const save = () => recordSettlement(3, 1, 999, 'bank_0001')
    vi.stubEnv('OKB_ENV', 'staging')
    expect(await save()).toBe(false)
    vi.stubEnv('OKB_ENV', 'production')
    await run("INSERT INTO payment_ledger(reference,refund_status) VALUES('order-1','requested')")
    expect(await save()).toBe(false)
    await run("UPDATE payment_ledger SET refund_status='rejected',reviewer_id=4")
    expect((await Promise.all([save(), save()])).sort()).toEqual([false, true])
    await order(2)
    await run("UPDATE orders SET status='paid' WHERE id=2")
    expect(await save()).toBe(false)
    expect(await recordSettlement(3, 2, 999, 'bank_0001')).toBe(false)
    expect(await recordSettlement(3, 2, 1000, 'bank_0002')).toBe(false)
    await order(3, 'airwallex', 'paid')
    expect((await adminStatement(3, recent))?.missing).toBe(1)
    expect(await recordSettlement(3, 2, 999, 'bank_0002')).toBe(false)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM creator_settlements').first('n')).toBe(1)
  }, 30_000)
})
