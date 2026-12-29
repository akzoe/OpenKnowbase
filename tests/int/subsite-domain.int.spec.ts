import * as fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { openSubsite, type ServiceResult, type SubsiteService, type Action } from '@/packages/subsites/create'
import { up } from '@/migrations/20261214_100001_subsites'

// Execute the actual migration's static DDL on an isolated D1 binding, without Payload startup.
vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: String.raw }))

let db: D1Database
let dispose: () => Promise<void>
let service: SubsiteService
const owner = { userId: '1' }
const editor = { userId: '2' }
const analyst = { userId: '3' }
const admin = { userId: '4' }
const pagination = { page: 1, limit: 50 }

beforeAll(async () => {
  const proxy = await getPlatformProxy<{ D1: D1Database }>({ persist: false, remoteBindings: false })
  db = proxy.env.D1
  dispose = proxy.dispose
  await up({ db: { run: (sql: string) => db.prepare(sql).run() } } as unknown as Parameters<typeof up>[0])
  await db.batch([
    'CREATE TABLE users (id INTEGER PRIMARY KEY, role TEXT, disabled INTEGER DEFAULT 0)',
    `INSERT INTO users VALUES (1, 'creator', 0), (2, 'reader', 0), (3, 'reader', 0),
      (4, 'admin', 0), (5, 'reader', 1)`,
    `CREATE TABLE knowledge_bases (id INTEGER PRIMARY KEY, creator_id INTEGER, sale_status TEXT,
      effective_version_id INTEGER, sale_blocked INTEGER, restricted INTEGER)`,
    'CREATE TABLE product_versions (id INTEGER PRIMARY KEY, base_id INTEGER, status TEXT)',
    `INSERT INTO knowledge_bases VALUES (7, 1, 'active', 9, 0, 0), (8, 1, 'active', 10, 0, 1)`,
    `INSERT INTO product_versions VALUES (9, 7, 'approved'), (10, 8, 'approved')`,
    `CREATE TABLE orders (id INTEGER PRIMARY KEY, reference TEXT UNIQUE, buyer_id INTEGER,
      base_id INTEGER, status TEXT, created_at TEXT)`,
    `INSERT INTO orders VALUES (1, 'order-1', 2, 7, 'paid', '2026-10-01')`,
    'CREATE TABLE grants (order_id INTEGER, ends_at TEXT)',
  ].map((sql) => db.prepare(sql)))
  service = openSubsite(db)
}, 30000)

afterAll(async () => { await dispose?.() })

function data<T>(result: ServiceResult<T>) {
  if (!result.ok) throw new Error(`${result.code} ${result.message}`)
  return result.data
}

async function create(slug: string) {
  const input = { name: '街区图鉴', ownerId: owner.userId, slug, idempotencyKey: `key-${slug}` }
  const { subsiteId } = data(await service.createSubsite(owner, input))
  const run = (action: Action, payload: Record<string, unknown> = {}, actor = owner, expectedRevision?: number) =>
    service.command(actor, { action, payload: { ...payload, subsiteId }, expectedRevision })
  const addPage = async () => {
    const page = data(await run('create_page', { title: '河边', key: 'home' }))
    const pageId = String(page.extra.id)
    data(await run('set_home_page', { pageId }))
    return pageId
  }
  const addGroup = async (label: string, parentId: string | null = null) =>
    String(data(await run('create_navigation_item', { label, parentId, target: { kind: 'group' } })).extra.id)
  return { subsiteId, run, addPage, addGroup, input }
}

describe('draft navigation validation', () => {
  // Commands reject cycles. Seed the stored graph directly to exercise validation of bad drafts.
  async function validateNavigation(slug: string, navigation: unknown[]) {
    const { subsiteId, addPage } = await create(slug)
    await addPage()
    await db.prepare("UPDATE subsites SET state = json_set(state, '$.navigation', json(?)) WHERE id = ?")
      .bind(JSON.stringify(navigation), subsiteId).run()
    return data(await service.validateDraft(owner, subsiteId))
  }

  const target = { kind: 'group' }

  it('interleaves target and parent issues with cycles, including tails but not descendants of missing parents', async () => {
    const { issues } = await validateNavigation('mixed-navigation', [
      { id: 'tail', parentId: 'a', target: { kind: 'page', pageId: 'absent' } },
      { id: 'orphan', parentId: 'gone', target: { kind: 'placement', placementId: 'missing' } },
      { id: 'a', parentId: 'b', target },
      { id: 'child', parentId: 'orphan', target },
      { id: 'b', parentId: 'a', target },
      { id: 'self', parentId: 'self', target },
      { id: 'other', parentId: 'tail', target },
    ])
    expect(issues).toEqual([
      { code: 'MISSING_PAGE', sourceId: 'tail', targetId: 'absent' },
      { code: 'NAVIGATION_CYCLE', itemId: 'tail' },
      { code: 'MISSING_PLACEMENT', sourceId: 'orphan', targetId: 'missing' },
      { code: 'MISSING_NAVIGATION_PARENT', itemId: 'orphan' },
      { code: 'NAVIGATION_CYCLE', itemId: 'a' },
      { code: 'NAVIGATION_CYCLE', itemId: 'b' },
      { code: 'NAVIGATION_CYCLE', itemId: 'self' },
      { code: 'NAVIGATION_CYCLE', itemId: 'other' },
    ])
  })

  it('matches per-row ancestor walks on random small graphs, including duplicate IDs', async () => {
    // Batch disjoint graphs into one draft to avoid a D1 round trip per sample.
    const edge = fc.record({
      id: fc.integer({ min: 0, max: 7 }),
      parent: fc.option(fc.integer({ min: 0, max: 8 })),
    })
    const graphs = await fc.sample(fc.array(edge, { minLength: 1, maxLength: 16 }), {
      seed: 4722, numRuns: 256,
    })
    const navigation = graphs.flatMap((graph, i) => graph.map(({ id, parent }) => ({
      id: `${i}:${id}`, parentId: parent === null ? null : `${i}:${parent}`, target,
    })))
    const parents = new Map(navigation.map(({ id, parentId }) => [id, parentId]))
    const expected = []
    for (const { id, parentId } of navigation) {
      if (parentId !== null && !parents.has(parentId)) {
        expected.push({ code: 'MISSING_NAVIGATION_PARENT', itemId: id })
      }
      const seen = new Set([id])
      let next = parentId
      while (next !== null && !seen.has(next)) {
        seen.add(next)
        next = parents.get(next) ?? null
      }
      if (next !== null) expected.push({ code: 'NAVIGATION_CYCLE', itemId: id })
    }
    expect((await validateNavigation('random-navigation', navigation)).issues).toEqual(expected)
  })

  it('validates a deep child-first chain without recursion', async () => {
    const size = 20_000
    const chain = Array.from({ length: size }, (_, i) => ({
      id: String(i), parentId: i + 1 === size ? null : String(i + 1), target,
    }))
    expect(await validateNavigation('deep-navigation', chain)).toEqual({ valid: true, issues: [] })
  })
})

describe('D1 subsite commands', () => {
  it('rejects mismatched command data before advancing the revision', async () => {
    const { subsiteId, run } = await create('command-shape')
    const before = data(await service.loadContext(owner, subsiteId)).subsite.revision
    expect(await run('publish', { userId: '2' })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    expect(await run('create_page', { slug: 'missing-title' })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    expect(data(await service.loadContext(owner, subsiteId)).subsite.revision).toBe(before)
  })

  it('deduplicates retries and commits exactly one audit record per winning revision', async () => {
    const { subsiteId, input, run } = await create('concurrent')
    expect(await service.createSubsite(owner, input)).toMatchObject({ ok: true, replayed: true, data: { subsiteId } })
    expect(await service.createSubsite(owner, { ...input, slug: 'other' })).toMatchObject({
      ok: false, details: { reason: 'IDEMPOTENCY_CONFLICT' },
    })
    expect(await service.createSubsite(owner, { ...input, idempotencyKey: 'other' })).toMatchObject({
      ok: false, details: { reason: 'SLUG_TAKEN' },
    })
    const attempts = await Promise.all(['first', 'second'].map((key) =>
      run('create_page', { title: key, key }, owner, 1)))
    expect(attempts.filter((r) => r.ok)).toHaveLength(1)
    expect(attempts).toContainEqual(expect.objectContaining({ ok: false, code: 'CONFLICT' }))
    const reopened = openSubsite(db)
    expect(data(await reopened.listPages(owner, subsiteId, pagination)).total).toBe(1)
    const audit = data(await reopened.listAudit(owner, subsiteId, pagination))
    expect(audit.rows.map(({ action }) => action)).toEqual(['create_page', 'create_subsite'])
    expect(audit.rows[0].details).toMatchObject({ revision: 2 })
    await expect(db.prepare('UPDATE subsite_changes SET audit = ? WHERE subsite_id = ?')
      .bind('{}', subsiteId).run()).rejects.toThrow()
  })

  it('checks membership, actual account existence, transfer and platform roles', async () => {
    const { subsiteId, run } = await create('members')
    expect(await service.loadContext(editor, subsiteId)).toMatchObject({ ok: false, code: 'NOT_FOUND' })
    for (const userId of ['5', '404']) {
      expect(await run('add_member', { userId, role: 'editor' })).toMatchObject({ ok: false })
    }
    data(await run('add_member', { userId: editor.userId, role: 'editor' }))
    data(await run('add_member', { userId: analyst.userId, role: 'analyst' }))
    expect(await run('publish', {}, editor)).toMatchObject({ ok: false, code: 'FORBIDDEN' })
    expect(await run('create_page', { key: 'test', title: '初稿' }, analyst)).toMatchObject({ ok: false, code: 'FORBIDDEN' })
    data(await run('create_page', { key: 'test', title: '初稿' }, editor))
    expect(data(await service.listMembers(analyst, subsiteId, pagination)).total).toBe(3)
    data(await run('transfer_ownership', { userId: editor.userId }))
    expect(data(await service.loadContext(owner, subsiteId)).role).toBe('editor')
    expect(data(await service.loadContext(editor, subsiteId)).role).toBe('owner')
    expect(await run('remove_member', { userId: editor.userId }, admin)).toMatchObject({ ok: false })
    data(await run('remove_member', { userId: analyst.userId }, admin))
    expect(data(await service.listSubsites(analyst, pagination)).rows.some((r) => r.id === subsiteId)).toBe(false)
    expect(data(await service.listSubsites(editor, pagination)).rows.some((r) => r.id === subsiteId)).toBe(true)
    await db.prepare('UPDATE users SET disabled = 1 WHERE id = 2').run()
    try {
      expect(await service.listSubsites(editor, pagination)).toMatchObject({ ok: false, code: 'UNAUTHORIZED' })
      expect(await service.loadContext(editor, subsiteId)).toMatchObject({ ok: false, code: 'UNAUTHORIZED' })
    } finally {
      await db.prepare('UPDATE users SET disabled = 0 WHERE id = 2').run()
    }
  })

  it('reads only site metadata and individual roles for editor and public lookups', async () => {
    const { subsiteId, input, run, addPage } = await create('metadata')
    const homePageId = await addPage()
    data(await run('add_member', { userId: editor.userId, role: 'editor' }))

    // Observe rows returned by D1, before the repository can discard draft content.
    const rows: unknown[] = []
    const reads = openSubsite({
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          async first() {
            const row = await db.prepare(sql).bind(...args).first()
            rows.push(row)
            return row
          },
        }),
      }),
    } as unknown as D1Database)
    const { subsite, role } = data(await reads.loadContext(editor, subsiteId))
    expect(role).toBe('editor')
    expect(subsite).toMatchObject({ id: subsiteId, slug: input.slug, settings: { homePageId } })
    expect(await reads.readPublic(input.slug)).toMatchObject({ ok: false, code: 'NOT_FOUND' })
    const site = JSON.stringify(subsite)
    expect(rows).toEqual([
      { site, duplicate_state: null }, { role: 'reader' }, { role: 'editor' }, { site, duplicate_state: null },
    ])
  })

  it('ignores non-object member entries while preserving matching roles', async () => {
    const { subsiteId, run } = await create('legacy-members')
    data(await run('add_member', { userId: editor.userId, role: 'editor' }))
    const row = await db.prepare('SELECT state FROM subsites WHERE id = ?')
      .bind(subsiteId).first<{ state: string }>()
    const state = JSON.parse(row!.state)
    state.members.unshift('legacy', 4, false, '{"userId":"2","role":"owner"}')
    await db.prepare('UPDATE subsites SET state = ? WHERE id = ?')
      .bind(JSON.stringify(state), subsiteId).run()

    expect(data(await service.loadContext(editor, subsiteId)).role).toBe('editor')
    expect(await service.loadContext(analyst, subsiteId)).toMatchObject({ ok: false, code: 'NOT_FOUND' })
  })

  it('uses the last duplicate site property like JSON.parse', async () => {
    const { subsiteId, input, run, addPage } = await create('legacy-site')
    await addPage()
    data(await run('publish'))
    const row = await db.prepare('SELECT state FROM subsites WHERE id = ?')
      .bind(subsiteId).first<{ state: string }>()
    const original = JSON.parse(row!.state).site
    const earlier = { ...original, name: 'obsolete', slug: 'obsolete' }
    const state = `{"site":${JSON.stringify(earlier)},${row!.state.slice(1)}`
    await db.prepare('UPDATE subsites SET state = ? WHERE id = ?').bind(state, subsiteId).run()

    expect(data(await service.loadContext(owner, subsiteId)).subsite).toEqual(original)
    expect(data(await service.readPublic(input.slug))).toMatchObject({
      subsite: { id: subsiteId, slug: input.slug, name: input.name }, versionNo: 1,
    })
  })

  it('scopes roles to the requested site and observes changes and removal immediately', async () => {
    const { subsiteId, run } = await create('role-changes')
    const other = await create('role-other')
    const context = () => service.loadContext(editor, subsiteId)
    data(await run('add_member', { userId: editor.userId, role: 'editor' }))
    expect(data(await context()).role).toBe('editor')
    expect(await service.loadContext(editor, other.subsiteId)).toMatchObject({ ok: false, code: 'NOT_FOUND' })
    data(await run('update_member_role', { userId: editor.userId, role: 'analyst' }))
    expect(data(await context()).role).toBe('analyst')
    data(await run('remove_member', { userId: editor.userId }))
    expect(await context()).toMatchObject({ ok: false, code: 'NOT_FOUND' })
    expect(await service.loadContext(editor, crypto.randomUUID())).toMatchObject({ ok: false, code: 'NOT_FOUND' })
    expect(await service.readPublic('missing-site')).toMatchObject({ ok: false, code: 'NOT_FOUND' })
  })

  it('commits one publication when two requests use the same revision', async () => {
    const { subsiteId, run, addPage } = await create('parallel-publish')
    await addPage()
    const revision = (await db.prepare('SELECT revision FROM subsites WHERE id=?')
      .bind(subsiteId).first<{ revision: number }>())!.revision
    const results = await Promise.all([run('publish', {}, owner, revision), run('publish', {}, owner, revision)])
    expect(results.filter(result => result.ok)).toHaveLength(1)
    expect(results).toContainEqual(expect.objectContaining({ ok: false, code: 'CONFLICT' }))
    expect(data(await service.listVersions(owner, subsiteId, pagination)).total).toBe(1)
  })

  it('separates drafts, immutable publication, version restoration and archive visibility', async () => {
    const { input, subsiteId, run, addPage } = await create('publication')
    const read = () => service.readPublic(input.slug)
    expect(await run('publish')).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    const pageId = await addPage()
    expect(await run('delete_page', { pageId })).toMatchObject({ ok: false })
    expect(await read()).toMatchObject({ ok: false })
    const publication = data(await run('publish'))
    data(await service.updateIdentity(owner, subsiteId, { name: '草稿名', revision: publication.revision }))
    data(await run('update_page', { pageId, title: '新标题' }))
    expect(data(await read())).toMatchObject({
      versionNo: 1, subsite: { name: input.name }, snapshot: { homePageId: pageId, pages: [{ title: '河边' }] },
    })
    expect(await run('rename_slug', { slug: 'moved' })).toMatchObject({ ok: false })
    data(await run('publish'))
    data(await run('restore_version', { versionNo: 1 }))
    expect(data(await read())).toMatchObject({ versionNo: 2, snapshot: { pages: [{ title: '新标题' }] } })
    expect(data(await service.getPage(owner, subsiteId, pageId)).title).toBe('河边')
    data(await run('publish'))
    expect(data(await service.listVersions(owner, subsiteId, pagination)).total).toBe(3)
    data(await run('archive'))
    expect(await run('publish')).toMatchObject({ ok: false })
    data(await run('restore_archive'))
    expect(await read()).toMatchObject({ ok: false })
    data(await run('publish'))
    data(await run('offline'))
    expect(await read()).toMatchObject({ ok: false })
  })

  it('removes a reordered subtree including every sibling branch without renumbering survivors', async () => {
    const { subsiteId, run, addGroup } = await create('navigation-delete')
    const root = await addGroup('root')
    const branch = await addGroup('branch', root)
    const keep = await addGroup('keep', root)
    const children = []
    for (let i = 0; i < 6; i++) children.push(await addGroup(`child-${i}`, branch))
    const first = await addGroup('first', children[0])
    const last = await addGroup('last', children[5])
    const ids = [last, keep, ...children, root, branch, first]
    data(await run('reorder_navigation', { ids }))
    data(await run('delete_navigation_item', { itemId: branch }))
    const rows = async () => data(await service.listNavigation(owner, subsiteId, pagination)).rows
    expect(await rows()).toMatchObject([
      { id: keep, parentId: root, sortNo: 1 }, { id: root, parentId: null, sortNo: 8 },
    ])
    data(await run('delete_navigation_item', { itemId: keep }))
    expect(await rows()).toMatchObject([{ id: root }])
  })

  it('reports cycles and missing navigation IDs without committing failed edits', async () => {
    const { subsiteId, run, addGroup } = await create('navigation-errors')
    const root = await addGroup('root')
    const child = await addGroup('child', root)
    const leaf = await addGroup('leaf', child)
    const missing = crypto.randomUUID()
    for (const parentId of [root, child, leaf]) {
      expect(await run('update_navigation_item', { itemId: root, parentId })).toMatchObject({
        ok: false, code: 'CONFLICT', details: { reason: 'NAVIGATION_CYCLE' },
      })
    }
    for (const action of ['update_navigation_item', 'delete_navigation_item'] as const) {
      expect(await run(action, { itemId: missing })).toMatchObject({
        ok: false, code: 'NOT_FOUND', details: { reason: 'ITEM_NOT_FOUND' },
      })
    }
    expect(await run('update_navigation_item', { itemId: leaf, parentId: missing })).toMatchObject({
      ok: false, code: 'NOT_FOUND', details: { reason: 'PARENT_NOT_FOUND' },
    })
    expect(data(await service.getNavigationItem(owner, subsiteId, root)).parentId).toBeNull()
    data(await run('update_navigation_item', { itemId: leaf, label: 'edited' }))
    expect(data(await service.getNavigationItem(owner, subsiteId, leaf)).parentId).toBe(child)
  })

  it('checks the entire existing ancestor path even on a label-only edit', async () => {
    const { subsiteId, run, addGroup } = await create('navigation-ancestors')
    const root = await addGroup('root')
    const child = await addGroup('child', root)
    const leaf = await addGroup('leaf', child)
    // Simulate a stored draft with a broken ancestor, then a loop not involving the edited item.
    for (const [parent, reason] of [[crypto.randomUUID(), 'PARENT_NOT_FOUND'], [child, 'NAVIGATION_CYCLE']]) {
      await db.prepare("UPDATE subsites SET state = json_set(state, '$.navigation[0].parentId', ?) WHERE id = ?")
        .bind(parent, subsiteId).run()
      expect(await run('update_navigation_item', { itemId: leaf, label: 'edited' })).toMatchObject({
        ok: false, details: { reason },
      })
    }
    data(await run('delete_navigation_item', { itemId: root }))
    expect(data(await service.listNavigation(owner, subsiteId, pagination)).total).toBe(0)
  })

  it('uses the first duplicate navigation ID when checking ancestors', async () => {
    const { subsiteId, run, addGroup } = await create('navigation-duplicates')
    const root = await addGroup('root')
    const child = await addGroup('child', root)
    const leaf = await addGroup('leaf', child)
    await db.prepare(`UPDATE subsites
      SET state = json_insert(state, '$.navigation[#]', json_set(json_extract(state, '$.navigation[0]'), '$.parentId', ?))
      WHERE id = ?`).bind(leaf, subsiteId).run()
    data(await run('update_navigation_item', { itemId: leaf, label: 'edited' }))

    await db.prepare(`UPDATE subsites
      SET state = json_set(state, '$.navigation[0].parentId', ?, '$.navigation[3].parentId', NULL)
      WHERE id = ?`).bind(leaf, subsiteId).run()
    expect(await run('update_navigation_item', { itemId: leaf, label: 'edited again' })).toMatchObject({
      ok: false, details: { reason: 'NAVIGATION_CYCLE' },
    })
  })

  it('rejects incomplete reorders and dangling targets', async () => {
    const { subsiteId, run, addPage, addGroup } = await create('navigation')
    await addPage()
    const parentId = await addGroup('街区')
    const child = await addGroup('路口', parentId)
    expect(await run('reorder_navigation', { ids: [child, child] })).toMatchObject({ ok: false })
    data(await run('reorder_navigation', { ids: [child, parentId] }))
    data(await run('delete_navigation_item', { itemId: parentId }))
    expect(data(await service.listNavigation(owner, subsiteId, pagination)).rows).toHaveLength(0)
    data(await run('create_navigation_item', { label: '缺页', target: { kind: 'page', pageId: crypto.randomUUID() } }))
    expect(data(await service.validateDraft(owner, subsiteId)).valid).toBe(false)
    expect(await run('publish')).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
  })

  it('validates live resources and scopes real orders and page views to the published site', async () => {
    const { subsiteId, run, addPage, input } = await create('analytics')
    const pageId = await addPage()
    const resource = { label: '图鉴', resourceKind: 'product', resourceId: '7' }
    expect(await run('create_placement', { ...resource, resourceId: '8' })).toMatchObject({ ok: false })
    data(await run('create_placement', resource))
    data(await run('add_member', { userId: editor.userId, role: 'editor' }))
    data(await run('publish'))
    const view = { slug: input.slug, viewerId: null, path: '/', pageId }
    data(await service.recordPageView(view))
    expect(await service.recordPageView({ ...view, pageId: crypto.randomUUID() })).toMatchObject({ ok: false })
    const order = { orderNumber: 'order-1' }
    expect(await run('record_order_attribution', order)).toMatchObject({ ok: false })
    data(await run('record_order_attribution', order, editor))
    expect(data(await service.getAttributedOrder(owner, subsiteId, order.orderNumber))).toMatchObject({
      order: { status: 'paid', readerId: editor.userId },
    })
    expect(data(await service.analytics(owner, subsiteId))).toMatchObject({
      pageViews: { total: 1, byPage: [{ pageId, count: 1 }] }, orders: { attributed: 1, paid: 1 },
    })
  })
})
