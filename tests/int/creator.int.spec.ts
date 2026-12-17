// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { legalVersion } from '@/packages/legal/version'
import { GET } from '@/app/(frontend)/api/v1/creator/dashboard/route'
import { cms, database } from '@/packages/storage/server'
import {
  createBase, noteDraft, ownedBase, ownedNote, productDraft, requestCreator, reviewVersion,
  saveNote, saveProduct, setSale, withdrawNote, yuanToFen,
} from '@/packages/publishing/author'
import type { User } from '@/payload-types'

// Only the request identity is substituted. Use the migrated D1 schema, Payload
// reads and writes, conditional batches and immutable audit trail in CI.
let actor: User | null
vi.mock('@/packages/identity/session', () => ({
  viewer: async () => actor,
  requireRole: async (role: string) => {
    if (!actor || actor.role !== role || actor.disabled) throw new Error('forbidden')
    return actor
  },
  requireUser: async () => {
    if (!actor || actor.disabled) throw new Error('unauthorized')
    return actor
  },
}))

const product = { title: '创作者测试', description: '测试用简介', category: '创作', price30: 1999, price365: 0 }
const noteFields = { title: '笔记一', body: '原文', summary: '概要', audience: 'members' as const, position: 1 }
const request = (query = '') => new Request(`https://example.invalid/api/v1/creator/dashboard${query}`)

it('converts decimal yuan to exact integer fen and rejects malformed prices', () => {
  expect(yuanToFen('1.01')).toBe(101)
  expect(yuanToFen('0.1')).toBe(10)
  expect(yuanToFen('0')).toBe(0)
  for (const value of ['', '-1', '1.111', '1e2', 'NaN', '9999999999999999999']) {
    expect(() => yuanToFen(value)).toThrow()
  }
})

describe.skipIf(process.env.OKB_LOCAL !== '1')('creator workflow on migrated D1', () => {
  let creator: User
  let other: User
  let reader: User
  let admin: User
  let db: D1Database

  async function fixture(role: User['role']) {
    const email = `${crypto.randomUUID()}@creator-test.invalid`
    const { meta } = await db.prepare('INSERT INTO users (role, email) VALUES (?, ?)').bind(role, email).run()
    const payload = await cms()
    return payload.findByID({ collection: 'users', id: meta.last_row_id, depth: 0 })
  }

  async function versionFor(base: number) {
    const payload = await cms()
    const { docs } = await payload.find({
      collection: 'product-versions', where: { base: { equals: base } }, sort: '-id', limit: 1, depth: 0,
    })
    return docs[0]
  }

  beforeAll(async () => {
    db = await database()
    creator = await fixture('creator')
    other = await fixture('creator')
    reader = await fixture('reader')
    admin = await fixture('admin')
  }, 30000)

  beforeEach(() => { actor = creator })

  afterAll(async () => {
    if (!creator || !other || !reader || !admin) return
    // Preserve the audit trail. Keep test products out of discovery and prevent
    // the test request from showing up in the later browser suite.
    await db.batch([
      db.prepare(`UPDATE knowledge_bases SET restricted = 1, sale_status = 'stopped'
        WHERE creator_id IN (?, ?)`).bind(creator.id, other.id),
      db.prepare('UPDATE users SET disabled = 1, creator_requested = 0 WHERE id IN (?, ?, ?, ?)')
        .bind(creator.id, other.id, reader.id, admin.id),
    ])
  })

  it('keeps reader applications separate from creator privileges', async () => {
    actor = reader
    await expect(createBase(product)).rejects.toThrow('forbidden')
    await expect(requestCreator('测试', 'login', '测试简介', 1)).rejects.toThrow('username')
    const submit = (id: number) => requestCreator('测试', `writer_test_${reader.id}`, '测试简介', id)
    await expect(submit(1)).rejects.toThrow('invitation')
    const created = await db.prepare(`INSERT INTO creator_terms(creator_id,actor_id,share_bps,reason)
      VALUES (?,?,8000,'测试邀请')`).bind(reader.id, admin.id).run()
    await expect(submit(created.meta.last_row_id + 1)).rejects.toThrow('invitation')
    await submit(created.meta.last_row_id)
    const result = await db.prepare('SELECT role, creator_requested FROM users WHERE id = ?').bind(reader.id).first()
    expect(result).toEqual({ role: 'reader', creator_requested: 1 })
    const accepted = await db.prepare("SELECT reason FROM audit_events WHERE action='creator.requested' AND actor_id=? ORDER BY id DESC LIMIT 1")
      .bind(reader.id).first('reason')
    expect(accepted).toBe(`邀请 #${created.meta.last_row_id} · 创作者协议 ${legalVersion}`)
  })

  it('preserves version facts, rejects stale forms and separates approval from sale', async () => {
    const base = await createBase(product)
    const id = base.id
    await expect(setSale(id, 1, 'active')).rejects.toThrow('active version')
    await expect(saveProduct(id, { ...product, price30: 0 }, true, base.updatedAt)).rejects.toThrow('one term')
    await saveProduct(id, product, true, base.updatedAt)
    const first = await versionFor(id)
    expect(first).toMatchObject({ ...product, status: 'pending' })
    await expect(db.prepare('UPDATE product_versions SET price30 = 1 WHERE id = ?').bind(first.id).run())
      .rejects.toThrow(/immutable product version/i)
    await expect(saveProduct(id, product, false, (await ownedBase(id)).updatedAt)).rejects.toThrow('under review')
    await expect(reviewVersion(first.id, 'approved', '')).rejects.toThrow('forbidden')
    actor = admin
    await expect(reviewVersion(first.id, 'rejected', '  ')).rejects.toThrow('原因')
    await reviewVersion(first.id, 'rejected', '请明确适用读者')
    await expect(reviewVersion(first.id, 'approved', '')).rejects.toThrow('审核')
    actor = creator
    const previous = await ownedBase(id)
    await expect(saveProduct(id, product, true, previous.updatedAt)).rejects.toThrow('Change the listing')
    const revision = { ...product, title: '写给初学者', price30: 2500 }
    await saveProduct(id, revision, false, previous.updatedAt)
    await expect(saveProduct(id, product, false, previous.updatedAt)).rejects.toThrow('changed elsewhere')
    const saved = await ownedBase(id)
    expect(productDraft(saved)).toEqual(revision)
    expect(saved.effectiveVersion).toBeFalsy()
    await saveProduct(id, revision, true, saved.updatedAt)
    const second = await versionFor(id)
    expect(second.id).not.toEqual(first.id)
    expect(await db.prepare('SELECT title, price30, status, reason FROM product_versions WHERE id = ?').bind(first.id).first())
      .toEqual({ title: product.title, price30: product.price30, status: 'rejected', reason: '请明确适用读者' })
    actor = admin
    await reviewVersion(second.id, 'approved', '')
    actor = creator
    expect(await ownedBase(id)).toMatchObject({ ...revision, saleStatus: 'stopped', effectiveVersion: second.id })
    await expect(setSale(id, first.id, 'active')).rejects.toThrow('active version')
    await setSale(id, second.id, 'active')
    const active = await ownedBase(id)
    expect(active.saleStatus).toBe('active')
    await saveProduct(id, { ...revision, price30: 3000 }, false, active.updatedAt)
    expect(await ownedBase(id)).toMatchObject({ ...revision, saleStatus: 'active' })
    await setSale(id, second.id, 'stopped')
    await db.prepare('UPDATE knowledge_bases SET sale_blocked = 1 WHERE id = ?').bind(id).run()
    await expect(setSale(id, second.id, 'active')).rejects.toThrow('restricted')
    const events = await db.prepare('SELECT action FROM audit_events WHERE target = ? ORDER BY id')
      .bind(`knowledge-base:${id}`).all()
    expect(events.results).toEqual([{ action: 'sale.active' }, { action: 'sale.stopped' }])
    await db.prepare('UPDATE knowledge_bases SET sale_blocked = 0 WHERE id = ?').bind(id).run()
    await setSale(id, second.id, 'active')
    await saveProduct(id, { ...revision, price30: 3000 }, true, (await ownedBase(id)).updatedAt)
    expect(await ownedBase(id)).toMatchObject({ ...revision, saleStatus: 'active' })
    const replacement = await versionFor(id)
    actor = admin
    await reviewVersion(replacement.id, 'approved', '')
    actor = creator
    expect(await ownedBase(id)).toMatchObject({ price30: 3000, saleStatus: 'stopped', effectiveVersion: replacement.id })
    await expect(setSale(id, second.id, 'active')).rejects.toThrow('active version')
  }, 30000)

  it('publishes a new note and records its assigned ID in the same batch', async () => {
    const base = await createBase(product)
    const id = await saveNote(base.id, null, noteFields, true, null)
    expect((await ownedNote(id)).note).toMatchObject({ status: 'published', audience: 'members' })
    const audit = await db.prepare(`SELECT COUNT(*) AS total FROM audit_events
      WHERE actor_id=? AND action='note.published' AND target=?`)
      .bind(creator.id, `note:${id}`).first()
    expect(audit).toEqual({ total: 1 })
  })

  it('protects live notes from stale drafts, audience changes, other creators and withdrawal edits', async () => {
    const base = await createBase(product)
    const id = await saveNote(base.id, null, noteFields, false, null)
    const original = (await ownedNote(id)).note
    expect(original.status).toBe('draft')
    await expect(withdrawNote(id, original.updatedAt)).rejects.toThrow('published notes')
    actor = other
    await expect(ownedNote(id)).rejects.toThrow('Knowledge base')
    await expect(saveProduct(base.id, product, false, base.updatedAt)).rejects.toThrow('Knowledge base')
    const otherBase = await createBase(product)
    await expect(saveNote(otherBase.id, id, noteFields, true, original.updatedAt)).rejects.toThrow('belongs to another knowledge base')
    actor = creator
    await db.prepare('UPDATE notes SET restricted = 1 WHERE id = ?').bind(id).run()
    await expect(saveNote(base.id, id, noteFields, true, original.updatedAt)).rejects.toThrow('Restricted')
    await db.prepare('UPDATE notes SET restricted = 0 WHERE id = ?').bind(id).run()
    await saveNote(base.id, id, noteFields, true, original.updatedAt)
    const live = (await ownedNote(id)).note
    await expect(saveNote(base.id, id, { ...noteFields, audience: 'public' }, true, live.updatedAt)).rejects.toThrow('visibility')
    const edit = { ...noteFields, body: '未公开的修改' }
    await saveNote(base.id, id, edit, false, live.updatedAt)
    await expect(saveNote(base.id, id, noteFields, true, live.updatedAt)).rejects.toThrow('changed elsewhere')
    await expect(withdrawNote(id, live.updatedAt)).rejects.toThrow('changed elsewhere')
    const saved = (await ownedNote(id)).note
    expect(saved.body).toBe(noteFields.body)
    expect(noteDraft(saved)).toEqual(edit)
    await saveNote(base.id, id, edit, true, saved.updatedAt)
    const published = (await ownedNote(id)).note
    expect(published).toMatchObject({ body: edit.body, publishedAt: live.publishedAt, status: 'published' })
    await withdrawNote(id, published.updatedAt)
    const final = (await ownedNote(id)).note
    expect(final.withdrawnAt).toBeTruthy()
    expect(final).toMatchObject({ body: edit.body, status: 'withdrawn' })
    await expect(saveNote(base.id, id, edit, true, final.updatedAt)).rejects.toThrow('withdrawn')
  }, 30000)

  it('returns only owned dashboard metadata and guards scoped details', async () => {
    actor = null
    expect((await GET(request())).status).toBe(401)
    actor = reader
    expect((await GET(request())).status).toBe(403)
    actor = creator
    const base = await createBase(product)
    const id = await saveNote(base.id, null, { ...noteFields, body: 'private test note' }, false, null)
    const dashboard = await GET(request())
    expect(dashboard.headers.get('cache-control')).toContain('no-store')
    const response = await dashboard.json()
    expect(response).toMatchObject({ data: { draftNotes: expect.arrayContaining([expect.objectContaining({ id })]) } })
    expect(JSON.stringify(response)).not.toContain('private test note')
    const specific = request(`?knowledgeBaseId=${base.id}`)
    expect(await (await GET(specific)).json()).toMatchObject({ data: { product: { draft: product } } })
    actor = other
    expect(await (await GET(specific)).json()).toMatchObject({ data: { knowledgeBase: null, product: null } })
  })
})
