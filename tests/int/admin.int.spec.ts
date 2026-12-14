// @vitest-environment node
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { governanceAction, refundAction, reviewAction } from '@/app/(frontend)/admin/actions'

const { requireRole, database, refundOrder, reviewVersion } = vi.hoisted(() => ({
  requireRole: vi.fn(), database: vi.fn(), refundOrder: vi.fn(), reviewVersion: vi.fn(),
}))
vi.mock('@/lib/auth', () => ({ requireRole }))
vi.mock('@/lib/cms', () => ({ database }))
vi.mock('@/lib/commerce', () => ({ refundOrder }))
vi.mock('@/lib/creator', () => ({ reviewVersion }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(url) } }))

function form(command: string, id = '2', reason = '  已核实  ') {
  const data = new FormData()
  data.set('command', command)
  data.set('id', id)
  data.set('reason', reason)
  return data
}

let db: DatabaseSync

beforeEach(() => {
  vi.resetAllMocks()
  requireRole.mockResolvedValue({ id: 1, role: 'admin' })
  db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users(id INTEGER PRIMARY KEY, role TEXT, disabled INTEGER, creator_requested INTEGER, updated_at TEXT, phone TEXT);
    CREATE TABLE users_sessions(_parent_id INTEGER);
    CREATE TABLE knowledge_bases(id INTEGER, sale_status TEXT, sale_blocked INTEGER, restricted INTEGER, updated_at TEXT);
    CREATE TABLE notes(id INTEGER, restricted INTEGER, updated_at TEXT);
    CREATE TABLE audit_events(actor_id INTEGER, action TEXT, target TEXT, reason TEXT);
    INSERT INTO users VALUES(1, 'admin', 0, 0, null, null), (2, 'reader', 0, 1, null, 'present'), (3, 'reader', 0, 0, null, null);
    INSERT INTO users_sessions VALUES(1), (2), (2);
    INSERT INTO knowledge_bases VALUES(2, 'active', 0, 0, null);
    INSERT INTO notes VALUES(2, 0, null);
  `)
  database.mockResolvedValue({
    prepare: (sql: string) => ({
      bind: (...values: SQLInputValue[]) => () => ({ meta: db.prepare(sql).run(...values) }),
    }),
    batch(statements: (() => unknown)[]) {
      db.exec('BEGIN')
      try {
        const result = statements.map((run) => run())
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  })
})

afterEach(() => db.close())

describe('admin actions', () => {
  it('requires a fresh admin check before every action', async () => {
    requireRole.mockRejectedValue(new Error('forbidden'))
    for (const action of [governanceAction, reviewAction, refundAction]) {
      await expect(action(form('approved'))).rejects.toThrow('forbidden')
    }
    expect(requireRole.mock.calls).toEqual([['admin'], ['admin'], ['admin']])
    expect(database).not.toHaveBeenCalled()
    expect(reviewVersion).not.toHaveBeenCalled()
    expect(refundOrder).not.toHaveBeenCalled()
  })

  it('only approves an open application once and records actor, reason and target', async () => {
    await expect(governanceAction(form('creator.approved'))).rejects.toThrow('/admin/users?result=saved')
    await expect(governanceAction(form('creator.approved'))).rejects.toThrow('result=failed')
    await expect(governanceAction(form('creator.approved', '3'))).rejects.toThrow('result=failed')
    expect(db.prepare('SELECT role, creator_requested FROM users WHERE id = 2').get())
      .toEqual({ role: 'creator', creator_requested: 0 })
    expect(db.prepare('SELECT * FROM audit_events').all()).toEqual([
      { actor_id: 1, action: 'creator.approved', target: 'user:2', reason: '已核实' },
    ])
  })

  it('protects admins and clears only the disabled account’s sessions', async () => {
    await expect(governanceAction(form('user.disabled', '1'))).rejects.toThrow('result=failed')
    await expect(governanceAction(form('user.disabled'))).rejects.toThrow('result=saved')
    await expect(governanceAction(form('creator.approved'))).rejects.toThrow('result=failed')
    expect(db.prepare('SELECT * FROM users_sessions').all()).toEqual([{ _parent_id: 1 }])
    await expect(governanceAction(form('user.enabled'))).rejects.toThrow('result=saved')
    db.exec('UPDATE users SET disabled = 1, phone = NULL WHERE id = 2')
    await expect(governanceAction(form('user.enabled'))).rejects.toThrow('result=failed')
  })

  it('separates forced stops from delivery and never restarts sales implicitly', async () => {
    for (const command of ['sale.blocked', 'base.restricted', 'sale.unblocked', 'note.restricted']) {
      await expect(governanceAction(form(command))).rejects.toThrow('/admin/kbs?result=saved')
    }
    expect(db.prepare('SELECT * FROM knowledge_bases').get())
      .toMatchObject({ sale_status: 'stopped', sale_blocked: 0, restricted: 1 })
    expect(db.prepare('SELECT restricted FROM notes').get()).toEqual({ restricted: 1 })
    expect(db.prepare('SELECT * FROM audit_events').all()).toHaveLength(4)
  })

  it('rejects unsupported decisions and missing reasons before writes', async () => {
    await expect(governanceAction(form('user.admin'))).rejects.toThrow('result=invalid')
    await expect(governanceAction(form('base.restored', '2', ' '))).rejects.toThrow('result=invalid')
    await expect(reviewAction(form('rejected', '2', ''))).rejects.toThrow('result=invalid')
    await expect(refundAction(form('refund', 'abc', ''))).rejects.toThrow('result=invalid')
    expect(database).not.toHaveBeenCalled()
    expect(reviewVersion).not.toHaveBeenCalled()
    expect(refundOrder).not.toHaveBeenCalled()
  })

  it('uses the authoritative review and refund services, without exposing their errors', async () => {
    await expect(reviewAction(form('approved'))).rejects.toThrow('/admin/content-review?result=saved')
    expect(reviewVersion).toHaveBeenCalledWith(2, 'approved', '已核实')
    refundOrder.mockRejectedValueOnce(new Error('private details'))
    await expect(refundAction(form('refund', 'abc'))).rejects.toThrow('/admin/orders?result=failed')
    expect(refundOrder).toHaveBeenCalledWith('abc', '已核实')
  })
})
