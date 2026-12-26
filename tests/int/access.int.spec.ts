import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import * as fc from 'fast-check'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/(frontend)/api/knowledge-notes/[id]/route'
import { recordOpening } from '@/app/(frontend)/kb-note/[id]/actions'
import ProductPage from '@/app/(frontend)/kb-profile/[id]/page'
import { creatorCards } from '@/packages/discovery/creator'
import { activeGrant, getBase, getCreator, listBases, listNotes } from '@/packages/reading/catalog'
import { readerLibrary } from '@/packages/reading/library'
import { noteMetadata, publicNoteOffer, readNote } from '@/packages/reading/note'
import type { KnowledgeBase, Note } from '@/payload-types'

const { viewer, guestGrant, database, find, findByID } = vi.hoisted(() => ({
  viewer: vi.fn(), guestGrant: vi.fn(), database: vi.fn(), find: vi.fn(), findByID: vi.fn(),
}))
vi.mock('@/packages/identity/session', () => ({ viewer }))
vi.mock('@/packages/guest-orders/proof', () => ({ guestGrant }))
vi.mock('@/packages/storage/server', () => ({ database, cms: async () => ({ find, findByID }) }))

const now = '2026-10-10T12:00:00.000Z'
const reader = { id: 7, role: 'reader' }
let db: DatabaseSync
let base: Partial<KnowledgeBase>
let note: Partial<Note>

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] })
  viewer.mockResolvedValue(null)
  guestGrant.mockResolvedValue(null)
  base = {
    id: 2, creator: 8, title: '写作', saleStatus: 'active', saleBlocked: false,
    effectiveVersion: 6, price30: 1200, price365: 0, restricted: false,
  }
  note = {
    id: 11, base: 2, title: '修改', summary: '从第一段开始', status: 'published',
    audience: 'members', body: '受保护正文', draft: { body: '未发布的修改' },
    publishedAt: '2026-10-01T00:00:00.000Z', updatedAt: now, position: 2, restricted: false,
  }
  findByID.mockImplementation(({ collection }) => collection === 'knowledge-bases' ? base : null)
  find.mockImplementation(({ collection }) => {
    if (collection === 'users') return { docs: [{ id: 8, username: 'writer', email: 'private' }] }
    if (collection === 'notes') return { docs: [{ id: 10, title: '开头' }, note, { id: 12, title: '结尾' }] }
    return { docs: [base] }
  })

  db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE knowledge_bases (id INTEGER PRIMARY KEY, restricted INTEGER, effective_version_id INTEGER,
      title TEXT, creator_id INTEGER, sale_status TEXT, sale_blocked INTEGER, price30 NUMERIC, price365 NUMERIC);
    CREATE TABLE product_versions (id INTEGER PRIMARY KEY, base_id INTEGER, status TEXT, title TEXT,
      price30 INTEGER, price365 INTEGER);
    INSERT INTO product_versions VALUES (6, 2, 'approved', '写作', 1200, 0);
    CREATE TABLE notes (id INTEGER PRIMARY KEY, base_id INTEGER, title TEXT, position NUMERIC,
      status TEXT, restricted INTEGER, summary TEXT, body TEXT, audience TEXT, published_at TEXT,
      withdrawn_at TEXT, updated_at TEXT);
    CREATE INDEX base_status_position_idx ON notes (base_id, status, position);
    INSERT INTO knowledge_bases VALUES (2, 0, 6, '写作', 8, 'active', 0, 1200, 0);
    ALTER TABLE notes ADD COLUMN section_id INTEGER;
    CREATE TABLE kb_sections(id INTEGER PRIMARY KEY,base_id INTEGER,title TEXT,position INTEGER);
    ALTER TABLE knowledge_bases ADD COLUMN archived_at TEXT;
    INSERT INTO notes (id, base_id, title, position, status, restricted)
      VALUES (10, 2, '开头', 1, 'published', 0), (11, 2, '修改', 2, 'published', 0),
        (12, 2, '结尾', 3, 'published', 0);
    UPDATE notes SET summary = '从第一段开始', body = '受保护正文', updated_at = '${now}',
      published_at = '2026-10-01T00:00:00.000Z', audience = CASE WHEN id = 10 THEN 'public' ELSE 'members' END;
    CREATE TABLE users (id INTEGER PRIMARY KEY, disabled INTEGER, role TEXT, username TEXT);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, buyer_id INTEGER, base_id INTEGER, status TEXT, paid_at TEXT);
    CREATE TABLE grants (id INTEGER PRIMARY KEY, buyer_id INTEGER, base_id INTEGER, order_id INTEGER,
      starts_at TEXT, ends_at TEXT, revoked_at TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE reading_history (key TEXT UNIQUE, reader_id INTEGER, base_id INTEGER,
      note_id INTEGER, opened_at TEXT, created_at TEXT, updated_at TEXT);
    INSERT INTO users VALUES (7, 0, 'reader', NULL), (8, 0, 'creator', 'writer');
    INSERT INTO orders VALUES (5, 7, 2, 'paid', '2026-10-02T00:00:00.000Z');
    INSERT INTO grants VALUES (4, 7, 2, 5, '2026-10-02T00:00:00.000Z',
      '2026-11-01T00:00:00.000Z', NULL, NULL, NULL);
  `)
  database.mockResolvedValue({
    prepare: (sql: string) => ({
      bind: (...values: SQLInputValue[]) => ({
        first: () => db.prepare(sql).get(...values) ?? null,
        all: () => ({ results: db.prepare(sql).all(...values) }),
        run: () => db.prepare(sql).run(...values),
      }),
    }),
  })
})

afterEach(() => {
  db.close()
  vi.useRealTimers()
})

function requestNote(id = '11') {
  return GET(new Request(`https://example.org/api/knowledge-notes/${id}`), {
    params: Promise.resolve({ id }),
  })
}

describe('知识库详情阅读入口', () => {
  const directory = [
    { id: 10, title: '开头', audience: 'public' },
    { id: 11, title: '修改', audience: 'members' },
    { id: 12, title: '结尾', audience: 'members' },
  ]

  async function panel(returnTo?: string, notes = directory) {
    Object.assign(base, { category: '写作', description: '写作练习' })
    find.mockImplementation(({ collection }) => ({ docs: collection === 'notes' ? notes : [] }))
    const html = renderToStaticMarkup(await ProductPage({
      params: Promise.resolve({ id: '2' }), searchParams: Promise.resolve({ returnTo }),
    }))
    const purchase = html.match(/<aside[^>]*id="purchase"[^>]*>(.*?)<\/aside>/s)?.[1]
    expect(purchase).toContain('Active subscription')
    return purchase
  }

  it('仅指定本库目录中的笔记时显示继续阅读', async () => {
    viewer.mockResolvedValue(reader)
    for (const target of [undefined, 'https://example.org/', '/kb-note/999']) {
      expect(await panel(target)).toMatch(/<a [^>]*href="\/kb-note\/11"[^>]*>Start reading<\/a>/)
    }
    expect(await panel('/kb-note/11')).toMatch(/<a [^>]*href="\/kb-note\/11"[^>]*>Continue reading<\/a>/)
    expect(await panel('/kb-note/12?q=1#part')).toMatch(/<a [^>]*href="\/kb-note\/12"[^>]*>Continue reading<\/a>/)
    expect(await panel('/kb-note/10')).toMatch(/<a [^>]*href="\/kb-note\/10"[^>]*>Continue reading<\/a>/)
  })

  it('[L24][L32] only an explicit in-directory target continues reading, even for the default note', async () => {
    viewer.mockResolvedValue(reader)
    await fc.assert(fc.asyncProperty(
      fc.uniqueArray(fc.integer({ min: 1, max: 99999 }), { minLength: 3, maxLength: 3 }),
      fc.string({ maxLength: 20 }),
      async ([sample, first, other], fragment) => {
        const notes = directory.map((entry, index) => ({ ...entry, position: index, id: [sample, first, other][index] }))
        const suffix = `?from=library#${encodeURIComponent(fragment)}`
        for (const id of [sample, first, other]) {
          expect(await panel(`/kb-note/${id}${suffix}`, notes))
            .toContain(`href="/kb-note/${id}">Continue reading</a>`)
        }
        for (const target of [undefined, `/kb-note/100000${suffix}`, `https://other.test/kb-note/${first}`]) {
          expect(await panel(target, notes)).toContain(`href="/kb-note/${first}">Start reading</a>`)
        }
      },
    ), { numRuns: 20 })
  })

  it('访客授权沿用公开笔记回退和空目录提示', async () => {
    guestGrant.mockResolvedValue({ id: 4 })
    expect(await panel(undefined, directory.slice(0, 1))).toMatch(/<a [^>]*href="\/kb-note\/10"[^>]*>Start reading<\/a>/)
    const empty = await panel(undefined, [])
    expect(empty).toContain('New notes will appear')
    expect(empty).not.toContain('/kb-note/')
  })
})

describe('public catalog and audience-safe reads', () => {
  it('only lists effective, active and unrestricted offerings and projects safe fields', async () => {
    await listBases()
    expect(find).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        effectiveVersion: { exists: true }, saleStatus: { equals: 'active' },
        restricted: { equals: false }, saleBlocked: { equals: false }, 'creator.disabled': { equals: false },
      }),
      select: { draft: false },
    }))
    expect(await getCreator(8)).toEqual({ id: 8, username: 'writer', displayName: 'writer', bio: '' })
    expect(JSON.stringify(await listNotes(2))).not.toMatch(/正文|未发布/)
    expect(find).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { base: { equals: 2 }, restricted: { equals: false }, status: { equals: 'published' } },
      sort: ['position', 'id'],
    }))
    base.effectiveVersion = null
    db.exec('UPDATE knowledge_bases SET effective_version_id = NULL')
    expect(await getBase(2)).toBeNull()
    expect(await listNotes(2)).toEqual([])
    expect(await readNote(10)).toBeNull()
  })

  it('scopes creator cards in the catalog query without changing public visibility or order', async () => {
    db.exec(`ALTER TABLE users ADD COLUMN display_name TEXT;
      INSERT INTO users VALUES (9, 0, 'creator', 'other', NULL);
      INSERT INTO knowledge_bases (id, creator_id, effective_version_id, sale_status, restricted, sale_blocked)
        VALUES (3, 9, 7, 'active', 0, 0), (4, 8, 8, 'active', 0, 0)`)
    const bases = [{ ...base, id: 4, effectiveVersion: 8 }, { ...base, id: 3, creator: 9, effectiveVersion: 7 }, base]
    find.mockImplementation(({ where }) => ({
      docs: where.creator ? bases.filter(row => row.creator === where.creator.equals) : bases,
    }))
    const visibility = {
      effectiveVersion: { exists: true }, restricted: { equals: false },
      saleStatus: { equals: 'active' }, saleBlocked: { equals: false },
      'creator.disabled': { equals: false }, 'creator.role': { equals: 'creator' },
    }
    const query = {
      collection: 'knowledge-bases', depth: 0, pagination: false, page: 1, limit: 100,
      select: { draft: false }, sort: ['-updatedAt', '-id'],
    }
    expect(await creatorCards(8)).toMatchObject([{ id: '4' }, { id: '2', noteCount: 3 }])
    expect(find).toHaveBeenCalledWith({ ...query, where: { ...visibility, creator: { equals: 8 } } })
    expect(await creatorCards(10)).toEqual([])
    expect(await listBases()).toEqual(bases)
    expect(find).toHaveBeenLastCalledWith({ ...query, where: visibility })
  })

  it('按栏目顺序翻页，未分栏排在末尾，目录不含正文', async () => {
    db.exec(`INSERT INTO kb_sections VALUES(1,2,'After',10),(2,2,'Start',1);
      UPDATE notes SET section_id=1 WHERE id=11;
      UPDATE notes SET section_id=2 WHERE id=12`)
    find.mockResolvedValue({docs: [{id:10}, {...note,sectionId:1}, {id:12,sectionId:2}]})
    const directory = await listNotes(2)
    expect(directory.map(n => n.id)).toEqual([12,11,10])
    expect(directory[0].section?.title).toBe('Start')
    expect(JSON.stringify(directory)).not.toContain('正文')
    expect(await readNote(11)).toMatchObject({ navigation: { previousNoteId: 12, nextNoteId: 10 } })
    expect(await readNote(12)).toMatchObject({ navigation: { previousNoteId: null, nextNoteId: 11 } })
    expect(await readNote(10)).toMatchObject({ navigation: { previousNoteId: 11, nextNoteId: null } })
    expect(await publicNoteOffer(2)).toMatchObject({ id: 12 })
  })

  it('[L27] the catalog, first paid offer and both SQL neighbors follow the same section sequence', async () => {
    const position = fc.integer({ min: 0, max: 3 })
    const entry = fc.record({ position, audience: fc.constantFrom('public', 'members') })
    const group = fc.array(entry, { minLength: 1, maxLength: 4 })
    const tied = [{ position: 0, audience: 'members' }]
    await fc.assert(fc.asyncProperty(
      fc.array(fc.record({ position, notes: group }), { minLength: 2, maxLength: 4 }),
      group,
      async (groups, ungrouped) => {
        db.exec('SAVEPOINT directory; DELETE FROM notes')
        try {
          const sections = groups.map((section, index) => ({ ...section, id: index + 1 }))
          const add = db.prepare(`INSERT INTO notes
            (id,base_id,title,position,status,restricted,audience,published_at,updated_at,section_id,body)
            VALUES (?,2,'标题',?,'published',0,?,'2026-10-01T00:00:00.000Z',?,?,'正文')`)
          let nextId = 100
          // Construct the expected order one section at a time, independently of SQL tuple comparison.
          const blocks = sections.sort((a, b) => a.position - b.position)
            .map(({ id, position, notes }) => {
              db.prepare("INSERT INTO kb_sections VALUES (?,2,'栏目',?)").run(id, position)
              return { sectionId: id, notes }
            })
          const ordered = [...blocks, { sectionId: null, notes: ungrouped }].flatMap(({ sectionId, notes }) =>
            notes.map(item => ({ ...item, id: nextId--, sectionId }))
              .sort((a, b) => a.position - b.position || a.id - b.id),
          )
          const input = [...ordered].reverse()
          for (const row of input) add.run(row.id, row.position, row.audience, now, row.sectionId)
          find.mockResolvedValue({ docs: input })
          expect((await listNotes(2)).map(row => row.id)).toEqual(ordered.map(row => row.id))
          expect((await publicNoteOffer(2))?.id).toBe(ordered.find(row => row.audience === 'members')?.id)
          for (const [i, row] of ordered.entries()) {
            expect(await readNote(row.id), 'next note in section order').toMatchObject({ navigation: {
              previousNoteId: ordered[i - 1]?.id ?? null,
              nextNoteId: ordered[i + 1]?.id ?? null,
            } })
          }
        } finally {
          db.exec('ROLLBACK TO directory; RELEASE directory')
        }
      },
    ), {
      numRuns: 30,
      examples: [[[{ position: 0, notes: tied }, { position: 1, notes: tied }], tied]],
    })
  })

  it('移至回收站后只有有效订阅者保留原有阅读权', async () => {
    base.archivedAt = now
    db.prepare("UPDATE knowledge_bases SET sale_status='stopped',archived_at=?").run(now)
    expect(await getBase(2)).toBeNull()
    expect(await readNote(10)).toBeNull()
    expect(await readNote(11)).toBeNull()
    expect(await noteMetadata(10)).toBeNull()
    viewer.mockResolvedValue(reader)
    expect(await getBase(2)).toBeTruthy()
    expect(await readNote(11)).toMatchObject({deliveryKind:'full'})
    db.prepare('UPDATE grants SET revoked_at=?').run(now)
    expect(await readNote(11)).toBeNull()
  })

  it('never reads the body for locked API responses or crawler metadata', async () => {
    const prepare = vi.spyOn(db, 'prepare')
    const response = await requestNote()
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    const result = await response.json()
    expect(result).toMatchObject({
      note: {
        deliveryKind: 'locked_preview', excerpt: note.summary,
        offers: [{ termDays: 30, amount: 1200 }],
        navigation: { previousNoteId: 10, nextNoteId: 12 },
      },
    })
    expect(JSON.stringify(result)).not.toMatch(/content|正文|未发布|private/)
    viewer.mockResolvedValue(reader)
    expect(await noteMetadata(11)).toEqual({ title: '修改', indexable: false, description: null })
    expect(findByID).not.toHaveBeenCalled()
    for (const [sql] of prepare.mock.calls) expect(sql).not.toMatch(/\bbody\b|\bdraft\b|\*/i)
  })

  it('reads a public note in two queries without loading the full catalog', async () => {
    const prepare = vi.spyOn(db, 'prepare')
    expect(await readNote(10)).toMatchObject({ deliveryKind: 'full', navigation: { nextNoteId: 11 } })
    expect(prepare).toHaveBeenCalledTimes(2)
    expect(find).not.toHaveBeenCalled()
    expect(findByID).not.toHaveBeenCalled()
  })

  it('offers the approved price and first visible member note after a public sample', async () => {
    db.exec(`UPDATE knowledge_bases SET price30 = 1;
      INSERT INTO notes (id, base_id, status, restricted, position, audience) VALUES
        (1, 2, 'published', 1, 0, 'members'), (2, 2, 'draft', 0, 0, 'members'),
        (3, 2, 'withdrawn', 0, 0, 'members'), (4, 9, 'published', 0, 0, 'members')`)
    const prepare = vi.spyOn(db, 'prepare')
    expect(await publicNoteOffer(2)).toEqual({
      id: 11, title: '修改', offers: [{ termDays: 30, amount: 1200 }],
    })
    expect(prepare.mock.calls[0][0]).not.toMatch(/\bbody\b/)
    guestGrant.mockResolvedValueOnce({ id: 4 })
    expect(await publicNoteOffer(2)).toBeNull()
    viewer.mockResolvedValue(reader)
    expect(await publicNoteOffer(2)).toBeNull()
    viewer.mockResolvedValue({ id: 8, role: 'creator' })
    expect(await publicNoteOffer(2)).toBeNull()
  })

  it.each([
    "UPDATE knowledge_bases SET sale_status = 'stopped'",
    'UPDATE knowledge_bases SET sale_blocked = 1',
    'UPDATE knowledge_bases SET restricted = 1',
    "UPDATE product_versions SET status = 'pending'",
    'UPDATE product_versions SET price30 = 0',
    'UPDATE users SET disabled = 1',
    "UPDATE notes SET audience = 'public'",
  ])('hides the public sample purchase link after %s', async (change) => {
    db.exec(change)
    expect(await publicNoteOffer(2)).toBeNull()
  })

  it('uses position and ID for navigation and skips hidden notes and other bases', async () => {
    db.exec(`
      UPDATE notes SET position = 2;
      INSERT INTO notes (id, base_id, title, position, status, restricted)
        VALUES (7, 2, '更早', 1, 'published', 0), (8, 2, '草稿', 1.5, 'draft', 0),
        (9, 2, '受限', 2, 'published', 1), (13, 2, '已撤回', 2, 'withdrawn', 0),
        (14, 3, '其他库', 2, 'published', 0);
    `)
    expect(await readNote(10)).toMatchObject({ navigation: {
      previousNoteId: 7, previousTitle: '更早', nextNoteId: 11, nextTitle: '修改',
    } })
    expect(await readNote(11)).toMatchObject({ navigation: {
      previousNoteId: 10, previousTitle: '开头', nextNoteId: 12, nextTitle: '结尾',
    } })
    db.exec('DELETE FROM notes WHERE id IN (7, 12)')
    expect(await readNote(10)).toMatchObject({ navigation: { previousNoteId: null, previousTitle: null } })
    expect(await readNote(11)).toMatchObject({ navigation: { nextNoteId: null, nextTitle: null } })
    expect(find.mock.calls.some(([query]) => query.collection === 'notes')).toBe(false)
  })

  it('keeps empty navigation for a single note and hides it for an unpublished base', async () => {
    db.exec('DELETE FROM notes WHERE id <> 11')
    expect(await readNote(11)).toMatchObject({ navigation: {
      previousNoteId: null, previousTitle: null, nextNoteId: null, nextTitle: null,
    } })
    viewer.mockResolvedValue({ id: 8, role: 'creator' })
    base.effectiveVersion = null
    db.exec('UPDATE knowledge_bases SET effective_version_id = NULL')
    expect(await readNote(11)).toMatchObject({ navigation: null })
  })

  it('serves only the published public revision and removes stopped notes from indexing', async () => {
    expect(await noteMetadata(10)).toMatchObject({ indexable: true, description: note.summary })
    expect(await readNote(10)).toMatchObject({ deliveryKind: 'full', content: note.body })
    expect(guestGrant).not.toHaveBeenCalled()
    db.exec("UPDATE knowledge_bases SET sale_status = 'stopped'")
    expect(await noteMetadata(10)).toMatchObject({ indexable: false })
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'locked_preview', offers: [] })
    viewer.mockResolvedValue(reader)
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'full', content: note.body })
    expect(JSON.stringify(await readNote(11))).not.toContain('未发布')
  })

  it('resolves ownership from the signed-in creator and hides drafts from grantees', async () => {
    db.exec("UPDATE notes SET status = 'draft' WHERE id = 11")
    viewer.mockResolvedValue(reader)
    expect((await requestNote()).status).toBe(404)
    viewer.mockResolvedValue({ id: 9, role: 'creator' })
    expect(await readNote(11)).toBeNull()
    viewer.mockResolvedValue({ id: 8, role: 'creator' })
    expect(await readNote(11)).toMatchObject({ isOwner: true, deliveryKind: 'full' })
    expect(await noteMetadata(11)).toBeNull()
  })

  it.each(['note', 'base'])('withholds content and private reasons under a %s restriction', async (target) => {
    viewer.mockResolvedValue(reader)
    if (target === 'base') db.exec('UPDATE knowledge_bases SET restricted = 1')
    else db.exec('UPDATE notes SET restricted = 1')
    expect(await readNote(11)).toEqual({ id: 11, kb_id: 2, deliveryKind: 'temporarily_restricted' })
    expect(await noteMetadata(11)).toBeNull()
    await recordOpening(11)
    expect(db.prepare('SELECT * FROM reading_history').all()).toEqual([])
  })

  it('withdraws from public view while preserving prior eligible access only', async () => {
    const withdrawnAt = '2026-10-08T00:00:00.000Z'
    db.prepare("UPDATE notes SET status = 'withdrawn', withdrawn_at = ?").run(withdrawnAt)
    expect(await readNote(10)).toBeNull()
    viewer.mockResolvedValue(reader)
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'full', navigation: null })
    db.prepare('UPDATE grants SET starts_at = ?').run(withdrawnAt)
    expect(await readNote(11)).toBeNull()
  })

  it('discards a revision changed after the access decision', async () => {
    guestGrant.mockImplementationOnce(() => {
      db.exec("UPDATE notes SET updated_at = '2026-10-11T00:00:00.000Z', body = '新正文' WHERE id = 11")
      return { id: 4, buyer: 7, base: 2 }
    })
    expect(await readNote(11)).toBeNull()
  })

  it.each(["disabled = 1", "role = 'reader'", "username = NULL"])('hides offers for a creator with %s', async (change) => {
    db.exec(`UPDATE users SET ${change} WHERE id = 8`)
    expect(await noteMetadata(10)).toMatchObject({ indexable: false })
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'locked_preview', offers: [] })
    viewer.mockResolvedValue(reader)
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'full', content: note.body })
  })

  it.each(['0', '-1', '1x', '1.5', '1e2', '9007199254740992'])('rejects invalid ID %s before querying', async (id) => {
    expect((await requestNote(id)).status).toBe(404)
    expect(database).not.toHaveBeenCalled()
    expect(findByID).not.toHaveBeenCalled()
  })
})

describe('delivery period and reading history', () => {
  it('uses an inclusive start and exclusive end for a matching buyer and base', async () => {
    db.prepare('UPDATE grants SET starts_at = ?').run(now)
    expect(await activeGrant(7, 2)).toMatchObject({ id: 4, order: 5 })
    expect(await activeGrant(7, 3)).toBeNull()
    expect(await activeGrant(8, 2)).toBeNull()
    vi.setSystemTime('2026-11-01T00:00:00.000Z')
    expect(await activeGrant(7, 2)).toBeNull()
  })

  it.each([
    "UPDATE grants SET starts_at = '2026-10-11T00:00:00.000Z'",
    "UPDATE grants SET revoked_at = '2026-10-10T12:00:00.000Z'",
    "UPDATE orders SET status = 'refunded'",
    'UPDATE orders SET buyer_id = 9',
    'UPDATE orders SET base_id = 3',
    'UPDATE users SET disabled = 1',
  ])('rechecks entitlement on every read after %s', async (change) => {
    viewer.mockResolvedValue(reader)
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'full' })
    db.exec(change)
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'locked_preview' })
    await recordOpening(11)
    expect(db.prepare('SELECT * FROM reading_history').all()).toEqual([])
  })

  it('keeps guest proof separate from identity and account history', async () => {
    guestGrant.mockResolvedValue({ id: 4, buyer: 7, base: 2 })
    const result = await (await requestNote()).json()
    expect(result).toMatchObject({ note: { deliveryKind: 'full', content: note.body } })
    expect(guestGrant).toHaveBeenCalledWith(2)
    expect(JSON.stringify(result)).not.toMatch(/buyer|readerId|order|grant/)
    database.mockClear()
    await recordOpening(11)
    expect(database).not.toHaveBeenCalled()
    viewer.mockResolvedValue({ id: 9, role: 'reader' })
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'locked_preview' })
  })

  it('resumes the last member note on another device after a public sample, until a refund', async () => {
    db.exec('ALTER TABLE knowledge_bases ADD COLUMN cover TEXT; ALTER TABLE orders ADD COLUMN title TEXT')
    viewer.mockResolvedValue(reader)
    await recordOpening(11)
    vi.setSystemTime('2026-10-11T00:00:00.000Z')
    expect(await recordOpening(12)).toBe(true)
    vi.setSystemTime('2026-10-12T00:00:00.000Z')
    await recordOpening(10)
    viewer.mockResolvedValue(null)
    expect(await recordOpening(10)).toBe(false)
    expect(await readNote(12)).toMatchObject({ deliveryKind: 'locked_preview' })
    vi.setSystemTime('2026-10-15T00:00:00.000Z')
    viewer.mockResolvedValue({ ...reader })
    const [entry] = await readerLibrary(reader.id)
    expect(entry.recent).toEqual({ id: 12, title: '结尾', openedAt: '2026-10-11T00:00:00.000Z' })
    expect(await readNote(entry.recent!.id)).toMatchObject({ deliveryKind: 'full', content: note.body })
    expect(await readerLibrary(9)).toEqual([])
    db.exec("UPDATE orders SET status = 'refunded'")
    expect(await recordOpening(12)).toBe(false)
    expect(await readerLibrary(reader.id)).toMatchObject([{ readable: false, recent: null }])
    expect(await readNote(12)).toMatchObject({ deliveryKind: 'locked_preview' })
  })

  it('updates a single resume point per reader and base on actual opens only', async () => {
    viewer.mockResolvedValue(reader)
    await requestNote()
    expect(db.prepare('SELECT * FROM reading_history').all()).toEqual([])
    await recordOpening(10)
    await recordOpening(11)
    expect(db.prepare('SELECT key, note_id FROM reading_history').all()).toEqual([{ key: '7:2', note_id: 11 }])
  })
})
