import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { GET as v1 } from '@/app/(frontend)/api/v1/creator/dashboard/route'
import { GET as v2 } from '@/app/api/v2/[[...path]]/route'

const { database, find } = vi.hoisted(() => ({ database: vi.fn(), find: vi.fn() }))
vi.mock('@/packages/identity/session', () => ({ viewer: async () => ({ id: 5, role: 'creator' }) }))
vi.mock('@/packages/storage/server', () => ({ database, cms: async () => ({ find }) }))

const draft = { title: 'Guide', category: 'Travel', description: 'Places', price30: 100, price365: 0 }
const restricted = { ...draft, id: 1, restricted: true, saleBlocked: true }
const open = { ...draft, id: 2, restricted: false, saleBlocked: false }

describe.each([{ version: 'v1', get: v1 }, { version: 'v2', get: v2 }])('$version creator dashboard', ({ version, get }) => {
  async function load(docs: typeof open[], statements: number, query = '') {
    const db = new DatabaseSync(':memory:')
    onTestFinished(() => db.close())
    db.exec(`
      CREATE TABLE knowledge_bases(id, creator_id, restricted, archived_at);
      CREATE TABLE notes(id, base_id, title, audience, status, updated_at, draft, restricted);
      INSERT INTO notes VALUES (11, 1, 'Hidden', 'members', 'published', '2026-12-01', '{}', 0),
        (22, 2, 'Preview', 'public', 'published', '2026-12-02', '{}', 0);
    `)
    for (const base of docs) {
      db.prepare('INSERT INTO knowledge_bases VALUES (?, 5, ?, NULL)').run(base.id, Number(base.restricted))
    }
    const all = vi.fn((sql: string, values: SQLInputValue[]) => ({ results: db.prepare(sql).all(...values) }))
    database.mockClear().mockResolvedValue({
      prepare: (sql: string) => ({ bind: (...values: SQLInputValue[]) => ({ all: () => all(sql, values) }) }),
    })
    find.mockResolvedValue({ docs })
    const response = await get(new Request(`https://example.test/api/${version}/creator/dashboard${query}`))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect.soft(database).toHaveBeenCalledTimes(statements)
    expect.soft(all).toHaveBeenCalledTimes(statements)
    const body = await response.json() as { data: Record<string, unknown> }
    return body.data
  }

  it.each([{ name: 'empty', docs: [] }, { name: 'restricted only', docs: [restricted] }])(
    'keeps metadata and four incomplete milestones without reading notes: $name', async ({ docs }) => {
      const data = await load(docs, 0)
      expect(data.knowledgeBases).toEqual(docs.map(({ id, restricted }) => expect.objectContaining({ id, restricted })))
      expect(data.products).toEqual(docs.map(({ id, saleBlocked }) => expect.objectContaining({ knowledgeBaseId: id, saleBlocked })))
      expect(data.draftNotes).toEqual([])
      expect(data.launchProgress).toEqual({
        steps: ['public-knowledge-base', 'public-preview', 'member-knowledge-note', 'product-draft']
          .map(key => ({ key, label: expect.any(String), complete: false })),
        completed: 0, total: 4, complete: false,
        nextAction: { label: 'Create a knowledge base', href: '/kb-create' },
      })
    },
  )

  it('reads notes once for mixed bases and counts only unrestricted content', async () => {
    const data = await load([restricted, open], 1)
    expect(data).toMatchObject({
      knowledgeBases: [{ id: 1, restricted: true }, { id: 2, restricted: false }],
      products: [{ knowledgeBaseId: 1 }, { knowledgeBaseId: 2 }],
      draftNotes: [{ id: 22, knowledgeBaseId: 2, title: 'Preview', updatedAt: '2026-12-02' }],
      launchProgress: { completed: 3, nextAction: { label: 'Publish a subscriber note', href: '/creator-products/2' } },
    })
  })

  it('returns scoped product details without reading notes even for an unrestricted base', async () => {
    const data = await load([open], 0, '?knowledgeBaseId=2')
    expect(data).toEqual({
      knowledgeBase: expect.objectContaining({ id: 2, restricted: false }),
      product: expect.objectContaining({ knowledgeBaseId: 2, draft }),
    })
  })
})
