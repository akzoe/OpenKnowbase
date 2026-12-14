// @vitest-environment node
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET, POST } from '@/app/api/v1/integration/[...segments]/route'

const { cms, database } = vi.hoisted(() => ({ cms: vi.fn(), database: vi.fn() }))
vi.mock('@/lib/cms', () => ({ cms, database }))

const key = `test-key-${'x'.repeat(32)}`
let db: DatabaseSync

type Row = Record<string, unknown>

function fakePayload() {
  return {
    find: vi.fn(async ({ collection, where }: { collection: string; where?: Row }) => {
      if (collection === 'users') {
        const phone = (where?.or as Row[] | undefined)?.[0]?.phone as Row | undefined
        const row = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone?.equals as string)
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
              effectiveVersion: row.effective_version_id ? { id: row.effective_version_id } : null,
              restricted: Boolean(row.restricted),
            }
          : null
      }
      if (collection === 'users') {
        const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Row | undefined
        return row
          ? {
              id,
              username: row.username,
              displayName: row.display_name,
              disabled: Boolean(row.disabled),
            }
          : null
      }
      return db.prepare('SELECT id FROM notes WHERE id = ?').get(id) ? { id } : null
    }),
    create: vi.fn(async ({ collection, data }: { collection: string; data: Row }) => {
      if (collection === 'users') {
        const result = db
          .prepare(`INSERT INTO users (role, phone, username, display_name, email, disabled, creator_requested)
            VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .run(
            data.role as string,
            data.phone as string,
            (data.username as string) ?? null,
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

function call(method: 'GET' | 'POST', path: string, body?: unknown, apiKey: string | null = key) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (apiKey !== null) headers['x-api-key'] = apiKey
  const request = new Request(`https://api.test${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  })
  const segments = path.split('?')[0].slice('/api/v1/integration'.length).split('/').filter(Boolean)
  const handler = method === 'GET' ? GET : POST
  return handler(request, { params: Promise.resolve({ segments }) })
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('OKB_API_KEY', key)
  db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY, role TEXT NOT NULL, phone TEXT, username TEXT,
      display_name TEXT, email TEXT, disabled INTEGER DEFAULT 0, creator_requested INTEGER DEFAULT 0
    );
    CREATE TABLE knowledge_bases (
      id INTEGER PRIMARY KEY, effective_version_id INTEGER, restricted INTEGER DEFAULT 0
    );
    CREATE TABLE notes (
      id INTEGER PRIMARY KEY, base_id INTEGER NOT NULL, title TEXT, summary TEXT, body TEXT,
      audience TEXT, status TEXT, position INTEGER, restricted INTEGER DEFAULT 0, published_at TEXT
    );
    CREATE TABLE comments (
      id INTEGER PRIMARY KEY, note_id INTEGER NOT NULL, author_id INTEGER,
      author_name TEXT NOT NULL, body TEXT NOT NULL, status TEXT DEFAULT 'visible',
      created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    INSERT INTO knowledge_bases VALUES (1, 10, 0);
    INSERT INTO notes (id, base_id, title, audience, status, position)
      VALUES (1, 1, '已有笔记', 'public', 'published', 1);
    INSERT INTO users (id, role, phone, username, display_name, email)
      VALUES (3, 'reader', '+8613800000003', 'reader3', '读者三', 'x@phone.openknowbase.invalid');
  `)
  cms.mockResolvedValue(fakePayload())
  database.mockResolvedValue(fakeDatabase())
})

afterEach(() => {
  db.close()
  vi.unstubAllEnvs()
})

describe('integration API', () => {
  it('fails closed without a configured key', async () => {
    vi.stubEnv('OKB_API_KEY', '')
    const response = await call('POST', '/api/v1/integration/users', {})
    expect(response.status).toBe(503)
  })

  it('rejects a wrong key before touching the database', async () => {
    const response = await call('POST', '/api/v1/integration/users', {}, 'wrong-key')
    expect(response.status).toBe(401)
    expect(cms).not.toHaveBeenCalled()
  })

  it('creates a reader account', async () => {
    const response = await call('POST', '/api/v1/integration/users', {
      phone: '13800000004',
      password: 'reader-pass-123',
      username: 'reader_demo',
      displayName: '示例读者',
    })
    const body = await response.json() as { data: { user: { role: string; username: string } } }
    expect(response.status).toBe(201)
    expect(body.data.user).toMatchObject({ role: 'reader', username: 'reader_demo' })
    expect(db.prepare('SELECT phone FROM users WHERE username = ?').get('reader_demo')).toBeTruthy()
  })

  it('returns conflict for an existing phone', async () => {
    const response = await call('POST', '/api/v1/integration/users', {
      phone: '13800000003',
      password: 'reader-pass-123',
    })
    expect(response.status).toBe(409)
  })

  it('creates a visible note and reports its visibility', async () => {
    const response = await call('POST', '/api/v1/integration/notes', {
      knowledgeBaseId: 1,
      title: '新笔记',
      summary: '摘要',
      body: '正文\n第二行',
    })
    const body = await response.json() as { data: { note: { id: number; visibility: string; position: number } } }
    expect(response.status).toBe(201)
    expect(body.data.note).toMatchObject({ visibility: 'public', position: 2 })
    expect(db.prepare('SELECT status FROM notes WHERE id = ?').get(body.data.note.id)).toMatchObject({ status: 'published' })
  })

  it('returns not found for a missing knowledge base', async () => {
    const response = await call('POST', '/api/v1/integration/notes', {
      knowledgeBaseId: 999,
      title: '新笔记',
      summary: '摘要',
      body: '正文',
    })
    expect(response.status).toBe(404)
  })

  it('creates and lists comments for a note', async () => {
    const created = await call('POST', '/api/v1/integration/comments', {
      noteId: 1,
      authorId: 3,
      body: '这段写得很清楚。',
    })
    expect(created.status).toBe(201)

    const listed = await call('GET', '/api/v1/integration/comments?noteId=1')
    const body = await listed.json() as { data: { authorName: string; body: string }[]; meta: { total: number } }
    expect(listed.status).toBe(200)
    expect(body.meta.total).toBe(1)
    expect(body.data[0]).toMatchObject({ authorName: '读者三', body: '这段写得很清楚。' })
  })

  it('rejects malformed JSON and unknown endpoints', async () => {
    const malformed = await call('POST', '/api/v1/integration/users', '{')
    expect(malformed.status).toBe(400)

    const unknown = await call('POST', '/api/v1/integration/unknown', {})
    expect(unknown.status).toBe(404)
  })
})
