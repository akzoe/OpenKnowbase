import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/(frontend)/api/knowledge-notes/[id]/route'
import { recordOpening } from '@/app/(frontend)/kb-note/[id]/actions'
import { activeGrant, getBase, getCreator, listBases, listNotes } from '@/lib/catalog'
import { noteMetadata, readNote } from '@/lib/reading'
import type { KnowledgeBase, Note } from '@/payload-types'

const { viewer, guestGrant, database, find, findByID } = vi.hoisted(() => ({
  viewer: vi.fn(), guestGrant: vi.fn(), database: vi.fn(), find: vi.fn(), findByID: vi.fn(),
}))
vi.mock('@/lib/auth', () => ({ viewer }))
vi.mock('@/lib/order-proof', () => ({ guestGrant }))
vi.mock('@/lib/cms', () => ({ database, cms: async () => ({ find, findByID }) }))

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
  findByID.mockImplementation(({ collection, id, select }) => {
    if (collection === 'knowledge-bases') return base
    if (collection === 'notes' && [10, 11].includes(id)) {
      const current = id === 10 ? { ...note, id, audience: 'public' } : note
      return Object.fromEntries(Object.entries(current).filter(([key]) => key === 'id' || select[key]))
    }
    return null
  })
  find.mockImplementation(({ collection }) => {
    if (collection === 'users') return { docs: [{ id: 8, username: 'writer', email: 'private' }] }
    if (collection === 'notes') return { docs: [{ id: 10, title: '开头' }, note, { id: 12, title: '结尾' }] }
    return { docs: [base] }
  })

  // Execute the same grant and history SQL as D1, without changing a shared database.
  db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, disabled INTEGER);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, buyer_id INTEGER, base_id INTEGER, status TEXT, paid_at TEXT);
    CREATE TABLE grants (id INTEGER PRIMARY KEY, buyer_id INTEGER, base_id INTEGER, order_id INTEGER,
      starts_at TEXT, ends_at TEXT, revoked_at TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE reading_history (key TEXT UNIQUE, reader_id INTEGER, base_id INTEGER,
      note_id INTEGER, opened_at TEXT, created_at TEXT, updated_at TEXT);
    INSERT INTO users VALUES (7, 0);
    INSERT INTO orders VALUES (5, 7, 2, 'paid', '2026-10-02T00:00:00.000Z');
    INSERT INTO grants VALUES (4, 7, 2, 5, '2026-10-02T00:00:00.000Z',
      '2026-11-01T00:00:00.000Z', NULL, NULL, NULL);
  `)
  database.mockResolvedValue({
    prepare: (sql: string) => ({
      bind: (...values: SQLInputValue[]) => ({
        first: () => db.prepare(sql).get(...values) ?? null,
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
    expect(await getBase(2)).toBeNull()
    expect(await listNotes(2)).toEqual([])
    expect(await readNote(10)).toBeNull()
  })

  it('never reads the body for locked API responses or crawler metadata', async () => {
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
    expect(findByID.mock.calls.some(([query]) => query.select.body)).toBe(false)
  })

  it('serves only the published public revision and removes stopped notes from indexing', async () => {
    expect(await noteMetadata(10)).toMatchObject({ indexable: true, description: note.summary })
    expect(await readNote(10)).toMatchObject({ deliveryKind: 'full', content: note.body })
    expect(guestGrant).not.toHaveBeenCalled()
    base.saleStatus = 'stopped'
    expect(await noteMetadata(10)).toMatchObject({ indexable: false })
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'locked_preview', offers: [] })
    viewer.mockResolvedValue(reader)
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'full', content: note.body })
    expect(JSON.stringify(await readNote(11))).not.toContain('未发布')
  })

  it('resolves ownership from the signed-in creator and hides drafts from grantees', async () => {
    note.status = 'draft'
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
    if (target === 'base') base.restricted = true
    else note.restricted = true
    expect(await readNote(11)).toEqual({ id: 11, kb_id: 2, deliveryKind: 'temporarily_restricted' })
    expect(await noteMetadata(11)).toBeNull()
    await recordOpening(11)
    expect(database).not.toHaveBeenCalled()
  })

  it('withdraws from public view while preserving prior eligible access only', async () => {
    note.status = 'withdrawn'
    note.withdrawnAt = '2026-10-08T00:00:00.000Z'
    expect(await readNote(10)).toBeNull()
    viewer.mockResolvedValue(reader)
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'full', navigation: null })
    db.prepare('UPDATE grants SET starts_at = ?').run(note.withdrawnAt)
    expect(await readNote(11)).toBeNull()
  })

  it.each(['0', '-1', '1x', '1.5', '1e2', '9007199254740992'])('rejects invalid ID %s before querying', async (id) => {
    expect((await requestNote(id)).status).toBe(404)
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
    await recordOpening(11)
    expect(database).not.toHaveBeenCalled()
    viewer.mockResolvedValue({ id: 9, role: 'reader' })
    expect(await readNote(11)).toMatchObject({ deliveryKind: 'locked_preview' })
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
