// @vitest-environment node
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import * as fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET, POST } from '@/app/api/v1/write/route'

const { cms, database } = vi.hoisted(() => ({ cms: vi.fn(), database: vi.fn() }))
vi.mock('@/packages/storage/server', () => ({ cms, database }))

const key = `test-key-${'x'.repeat(32)}`
let db: DatabaseSync
let payload: ReturnType<typeof fakePayload>

type Row = Record<string, unknown>

function fakePayload() {
  return {
    find: vi.fn(async ({ collection, where }: { collection: string; where?: Row }) => {
      if (collection === 'users') {
        const phone = (where?.phone as Row).equals
        const row = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone as string)
        return { docs: row ? [row] : [] }
      }
      if (collection === 'notes') {
        const base = (where?.base as Row).equals
        const row = db.prepare('SELECT position FROM notes WHERE base_id = ? ORDER BY position DESC LIMIT 1').get(base as number)
        return { docs: row ? [row] : [] }
      }
      return { docs: [] }
    }),
    findByID: vi.fn(async ({ collection, id }: { collection: string; id: number }) => {
      if (collection === 'knowledge-bases') {
        const row = db.prepare('SELECT * FROM knowledge_bases WHERE id = ?').get(id) as Row | undefined
        return row
          ? {
              id,
              archivedAt: row.archived_at,
              effectiveVersion: row.effective_version_id ? { id: row.effective_version_id } : null,
              restricted: Boolean(row.restricted),
            }
          : null
      }
      if (collection === 'users') {
        const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Row | undefined
        return row
          ? { id, displayName: row.display_name, disabled: Boolean(row.disabled) }
          : null
      }
      return db.prepare('SELECT id FROM notes WHERE id = ?').get(id) ? { id } : null
    }),
    create: vi.fn(async ({ collection, data }: { collection: string; data: Row }) => {
      if (collection === 'users') {
        const result = db
          .prepare(`INSERT INTO users (role, phone, display_name, email, disabled, creator_requested)
            VALUES (?, ?, ?, ?, ?, ?)`)
          .run(
            data.role as string,
            data.phone as string,
            (data.displayName as string) ?? null,
            data.email as string,
            0,
            0,
          )
        return { id: Number(result.lastInsertRowid), ...data }
      }
      const result = db
        .prepare(`INSERT INTO notes (base_id, title, summary, body, audience, status, position, restricted, published_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          data.base as number,
          data.title as string,
          data.summary as string,
          data.body as string,
          data.audience as string,
          data.status as string,
          data.position as number,
          0,
          (data.publishedAt as string) ?? null,
        )
      return { id: Number(result.lastInsertRowid), ...data }
    }),
  }
}

function fakeDatabase() {
  return {
    prepare: (sql: string) => {
      const run = (...bindings: SQLInputValue[]) => {
        const result = db.prepare(sql).run(...bindings)
        return { meta: { last_row_id: Number(result.lastInsertRowid), changes: Number(result.changes) } }
      }
      return {
        bind: (...bindings: SQLInputValue[]) => ({
          run: () => run(...bindings),
          first: () => db.prepare(sql).get(...bindings),
          all: () => ({ results: db.prepare(sql).all(...bindings) }),
        }),
      }
    },
  }
}

function call(method: 'GET' | 'POST', body?: unknown, apiKey: string | null = key) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (apiKey !== null) headers['x-api-key'] = apiKey
  const request = new Request(`https://api.test/api/v1/write${method === 'GET' ? '?noteId=1' : ''}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  })
  return method === 'GET' ? GET(request) : POST(request)
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('OKB_API_KEY', key)
  db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY, role TEXT NOT NULL, phone TEXT, display_name TEXT,
      email TEXT, disabled INTEGER DEFAULT 0, creator_requested INTEGER DEFAULT 0
    );
    CREATE TABLE knowledge_bases (
      id INTEGER PRIMARY KEY, effective_version_id INTEGER, restricted INTEGER DEFAULT 0, archived_at TEXT
    );
    CREATE TABLE notes (
      id INTEGER PRIMARY KEY, base_id INTEGER NOT NULL, title TEXT, summary TEXT, body TEXT,
      audience TEXT, status TEXT, position INTEGER, restricted INTEGER DEFAULT 0, published_at TEXT
    );
    CREATE TABLE comments (
      id INTEGER PRIMARY KEY, note_id INTEGER NOT NULL, author_id INTEGER,
      author_name TEXT NOT NULL, body TEXT NOT NULL,
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    INSERT INTO knowledge_bases (id, effective_version_id) VALUES (1, 10);
    INSERT INTO notes (id, base_id, title, audience, status, position)
      VALUES (1, 1, '已有笔记', 'public', 'published', 1);
    INSERT INTO users (id, role, phone, display_name, email)
      VALUES (3, 'reader', '+8613800000003', '读者三', 'x@phone.openknowbase.invalid');
  `)
  payload = fakePayload()
  cms.mockResolvedValue(payload)
  database.mockResolvedValue(fakeDatabase())
})

afterEach(() => {
  db.close()
  vi.unstubAllEnvs()
})

describe('write API', () => {
  it('fails closed without a configured key', async () => {
    vi.stubEnv('OKB_API_KEY', '')
    expect((await call('POST', {})).status).toBe(503)
  })

  it('rejects a wrong key before touching the database', async () => {
    expect((await call('POST', {}, 'wrong-key')).status).toBe(401)
    expect(cms).not.toHaveBeenCalled()
  })

  it('creates a reader account', async () => {
    const response = await call('POST', {
      type: 'user',
      phone: '13800000004',
      password: crypto.randomUUID(),
      displayName: '示例读者',
    })
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ ok: true, type: 'user' })
    expect(db.prepare('SELECT phone FROM users WHERE display_name = ?').get('示例读者')).toBeTruthy()
  })

  it('returns conflict for an existing phone', async () => {
    const response = await call('POST', {
      type: 'user',
      phone: '13800000003',
      password: crypto.randomUUID(),
    })
    expect(response.status).toBe(409)
  })

  it('rejects archived bases before looking up a position or writing', async () => {
    db.exec("UPDATE knowledge_bases SET archived_at = '2026-01-01T00:00:00Z' WHERE id = 1")
    const response = await call('POST', { type: 'note', knowledgeBaseId: 1, title: '新笔记', body: '正文' })
    expect(response.status).toBe(404)
    expect(payload.find).not.toHaveBeenCalled()
    expect(payload.create).not.toHaveBeenCalled()
  })

  it('requests only visibility, archive and position fields and starts an empty base at 1', async () => {
    db.exec('INSERT INTO knowledge_bases (id) VALUES (2)')
    const response = await call('POST', { type: 'note', knowledgeBaseId: 2, title: '首篇', body: '正文' })
    expect(response.status).toBe(201)
    expect(payload.findByID).toHaveBeenCalledExactlyOnceWith({
      collection: 'knowledge-bases', id: 2, depth: 0, disableErrors: true,
      select: { archivedAt: true, effectiveVersion: true, restricted: true },
    })
    expect(payload.find).toHaveBeenCalledExactlyOnceWith({
      collection: 'notes', depth: 0, limit: 1, pagination: false, sort: '-position',
      select: { position: true }, where: { base: { equals: 2 } },
    })
    expect(db.prepare('SELECT position FROM notes WHERE base_id = 2').get()).toEqual({ position: 1 })
  })

  it.each(['draft', 'withdrawn', 'published'])('appends after a restricted %s note in the same base', async (status) => {
    db.exec(`
      INSERT INTO knowledge_bases (id) VALUES (2);
      INSERT INTO notes (base_id, status, position) VALUES (2, 'published', 99);
    `)
    db.prepare('INSERT INTO notes (base_id, status, position, restricted) VALUES (1, ?, 7, 1)').run(status)
    const response = await call('POST', { type: 'note', knowledgeBaseId: 1, title: '新笔记', body: '正文' })
    expect(response.status).toBe(201)
    const { id } = await response.json() as { id: number }
    expect(db.prepare('SELECT base_id, position FROM notes WHERE id = ?').get(id))
      .toEqual({ base_id: 1, position: 8 })
  })

  it('creates a published note and reports visibility', async () => {
    const response = await call('POST', {
      type: 'note',
      knowledgeBaseId: 1,
      title: '新笔记',
      body: '正文\n第二行',
    })
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ ok: true, type: 'note', visibility: 'public' })
    expect(db.prepare("SELECT status FROM notes WHERE title = '新笔记'").get()).toMatchObject({ status: 'published' })
  })

  it('collapses whitespace before cutting automatic summaries at 160 UTF-16 units', async () => {
    const payload = fakePayload()
    cms.mockResolvedValue(payload)
    for (const body of [
      '  第一行\n\t第二行\u00a0\u3000末尾  ',
      `${'a '.repeat(99_999)}ab`,
      `开${'\u3000'.repeat(199_998)}尾`,
      '字\r\n\u2028'.repeat(200),
      `${'a'.repeat(159)}\t\nend`,
      `${'字'.repeat(159)}😀end`,
      `${'a'.repeat(157)}\t\t😀end`,
    ]) {
      const response = await call('POST', { type: 'note', knowledgeBaseId: 1, title: '摘要', body })
      expect(response.status).toBe(201)
      // SQLite replaces lone surrogates, so check the value passed to Payload directly.
      expect(payload.create.mock.lastCall?.[0].data).toMatchObject({
        body: body.trim(), summary: body.trim().replace(/\s+/g, ' ').slice(0, 160),
      })
    }
  })

  it('keeps the full manual summary and its internal whitespace', async () => {
    const summary = `  ${'摘要'.repeat(100)}\n\t结尾  `
    const response = await call('POST', { type: 'note', knowledgeBaseId: 1, title: '手写', body: '正文', summary })
    expect(response.status).toBe(201)
    expect(db.prepare("SELECT summary FROM notes WHERE title = '手写'").get()).toEqual({ summary: summary.trim() })
  })

  it('preserves the members audience in storage and reports the current base visibility', async () => {
    for (const [version, restricted, visibility] of [
      [10, 0, 'members'], [10, 1, 'restricted'], [null, 0, 'unpublished'],
    ] as const) {
      db.prepare('UPDATE knowledge_bases SET effective_version_id = ?, restricted = ? WHERE id = 1')
        .run(version, restricted)
      const response = await call('POST', {
        type: 'note', knowledgeBaseId: 1, title: '订阅笔记', audience: 'members',
        summary: '公开摘要', body: '会员正文',
      })
      expect(response.status).toBe(201)
      const result = await response.json() as { id: number }
      expect(result).toMatchObject({ ok: true, type: 'note', visibility })
      expect(db.prepare('SELECT audience, summary, status FROM notes WHERE id = ?').get(result.id))
        .toEqual({ audience: 'members', summary: '公开摘要', status: 'published' })
    }
  })

  it('[L2] base visibility affects the receipt but never downgrades the stored audience', async () => {
    await fc.assert(fc.asyncProperty(
      fc.option(fc.integer({ min: 1, max: 99999 })),
      fc.boolean(),
      fc.string({ maxLength: 80 }),
      async (version, restricted, text) => {
        db.exec('SAVEPOINT visibility')
        try {
          db.prepare('UPDATE knowledge_bases SET effective_version_id = ?, restricted = ? WHERE id = 1')
            .run(version, Number(restricted))
          for (const audience of ['members', 'public', undefined]) {
            const summary = `摘要:${text}。`
            const body = `正文:\n${text}。`
            const response = await call('POST', {
              type: 'note', knowledgeBaseId: 1, title: '测试', audience, summary, body,
            })
            expect(response.status).toBe(201)
            const result = await response.json() as { id: number; visibility: string }
            const stored = db.prepare('SELECT audience, summary, body, status FROM notes WHERE id = ?').get(result.id)
            const expected = audience ?? 'public'
            expect(stored, 'persisted note audience').toEqual({ audience: expected, summary, body, status: 'published' })
            expect(result.visibility).toBe(version === null ? 'unpublished' : restricted ? 'restricted' : expected)
          }
        } finally {
          db.exec('ROLLBACK TO visibility; RELEASE visibility')
        }
      },
    ), { numRuns: 40 })
  })

  it('creates and lists comments for a note', async () => {
    const created = await call('POST', {
      type: 'comment',
      noteId: 1,
      authorId: 3,
      body: '这段写得很清楚。',
    })
    expect(created.status).toBe(201)

    const listed = await call('GET')
    const body = await listed.json() as { comments: { authorName: string }[] }
    expect(listed.status).toBe(200)
    expect(body.comments[0]).toMatchObject({ authorName: '读者三' })
  })

  it('rejects malformed input and missing targets', async () => {
    expect((await call('POST', '{')).status).toBe(400)
    expect((await call('POST', { type: 'note', knowledgeBaseId: 999, title: 'x', body: 'x' })).status).toBe(404)
  })
})
