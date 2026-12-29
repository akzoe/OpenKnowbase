import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { id, input, type WriteInput } from './lib/input'
import { cms, database } from '@/packages/storage/server'
import { normalizePhone, phoneEmail } from '@/packages/identity/addresses'

const digest = (value: string) => createHash('sha256').update(value).digest()

function denied(request: Request) {
  const configured = process.env.OKB_API_KEY?.trim()
  if (!configured || configured.length < 24) {
    return Response.json({ ok: false, error: 'OKB_API_KEY is not configured' }, { status: 503 })
  }
  const supplied = request.headers.get('x-api-key')?.trim()
  if (!supplied || !timingSafeEqual(digest(configured), digest(supplied))) {
    return Response.json({ ok: false, error: 'invalid API key' }, { status: 401 })
  }
  return null
}

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } })
const fail = (status: number, error: string) => reply({ ok: false, error }, status)

async function createUser(data: Extract<WriteInput, { type: 'user' }>) {
  const phone = normalizePhone(data.phone)
  if (!phone) return fail(400, 'invalid phone number')

  const payload = await cms()
  const existing = await payload.find({
    collection: 'users',
    depth: 0,
    limit: 1,
    where: { phone: { equals: phone } },
  })
  if (existing.docs.length) return fail(409, 'user already exists')

  const user = await payload.create({
    collection: 'users',
    overrideAccess: true,
    depth: 0,
    data: {
      email: phoneEmail(phone),
      phone,
      password: data.password,
      role: 'reader',
      disabled: false,
      creatorRequested: false,
      ...(data.displayName ? { displayName: data.displayName } : {}),
    },
  })
  return reply({ ok: true, type: 'user', id: user.id }, 201)
}

function noteSummary(body: string) {
  const limit = 160
  let summary = ''
  while (body) {
    const chunk = body.slice(0, limit - summary.length)
    summary += chunk.replace(/\s+/g, ' ')
    if (summary.length === limit || chunk.length === body.length) break

    body = body.slice(chunk.length)
    // A whitespace run crossing the chunk boundary already contributed its space.
    if (summary.endsWith(' ')) body = body.replace(/^\s+/, '')
  }
  return summary
}

async function createNote(data: Extract<WriteInput, { type: 'note' }>) {
  const payload = await cms()
  const base = await payload.findByID({
    collection: 'knowledge-bases',
    id: data.knowledgeBaseId,
    depth: 0,
    disableErrors: true,
    select: { archivedAt: true, effectiveVersion: true, restricted: true },
  })
  if (!base || base.archivedAt) return fail(404, 'knowledge base not found')

  const last = await payload.find({
    collection: 'notes',
    depth: 0,
    limit: 1,
    pagination: false,
    select: { position: true },
    sort: '-position',
    where: { base: { equals: base.id } },
  })
  const note = await payload.create({
    collection: 'notes',
    overrideAccess: true,
    depth: 0,
    data: {
      base: base.id,
      title: data.title,
      summary: data.summary ?? noteSummary(data.body),
      body: data.body,
      audience: data.audience,
      status: 'published',
      position: (last.docs[0]?.position ?? 0) + 1,
      restricted: false,
      publishedAt: new Date().toISOString(),
    },
  })
  const visibility = !base.effectiveVersion
    ? 'unpublished'
    : base.restricted
      ? 'restricted'
      : data.audience === 'public'
        ? 'public'
        : 'members'
  return reply({ ok: true, type: 'note', id: note.id, visibility }, 201)
}

async function createComment(data: Extract<WriteInput, { type: 'comment' }>) {
  const payload = await cms()
  const note = await payload.findByID({ collection: 'notes', id: data.noteId, depth: 0, disableErrors: true })
  if (!note) return fail(404, 'note not found')

  let authorId: number | null = null
  let authorName = data.authorName
  if (data.authorId) {
    const author = await payload.findByID({
      collection: 'users',
      id: data.authorId,
      depth: 0,
      disableErrors: true,
    })
    if (!author || author.disabled) return fail(400, 'author is not available')
    authorId = author.id
    authorName = author.displayName?.trim() || authorName
  }

  const db = await database()
  const result = await db
    .prepare('INSERT INTO comments (note_id, author_id, author_name, body) VALUES (?, ?, ?, ?)')
    .bind(note.id, authorId, authorName || 'Reader', data.body)
    .run()
  return reply({ ok: true, type: 'comment', id: Number(result.meta.last_row_id) }, 201)
}

export async function POST(request: Request) {
  const blocked = denied(request)
  if (blocked) return blocked
  try {
    const data = input.parse(await request.json())
    if (data.type === 'user') return await createUser(data)
    if (data.type === 'note') return await createNote(data)
    return await createComment(data)
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return fail(400, 'invalid JSON body')
    }
    console.error('[write-api]', error instanceof Error ? error.message : 'unknown error')
    return fail(500, 'write failed')
  }
}

export async function GET(request: Request) {
  const blocked = denied(request)
  if (blocked) return blocked
  const noteId = id.safeParse(new URL(request.url).searchParams.get('noteId'))
  if (!noteId.success) return fail(400, 'noteId is required')

  const db = await database()
  const rows = await db
    .prepare(`SELECT id, note_id AS noteId, author_id AS authorId, author_name AS authorName,
      body, created_at AS createdAt FROM comments WHERE note_id = ? ORDER BY id LIMIT 200`)
    .bind(noteId.data)
    .all()
  return reply({ ok: true, comments: rows.results })
}
