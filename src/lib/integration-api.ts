import 'server-only'

import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { v1Response } from '@/lib/account-api'
import { cms, database } from '@/lib/cms'
import { isUsernameAvailableFormat, normalizePhone, phoneEmail } from '@/lib/identity'
import type { KnowledgeBase, User } from '@/payload-types'

const digest = (value: string) => createHash('sha256').update(value).digest()

function keyStatus(request: Request): 'ok' | 'missing' | 'invalid' {
  const configured = process.env.OKB_API_KEY?.trim()
  if (!configured || configured.length < 24) return 'missing'
  const supplied = request.headers.get('x-api-key')?.trim()
  if (!supplied) return 'invalid'
  return timingSafeEqual(digest(configured), digest(supplied)) ? 'ok' : 'invalid'
}

function fail(request: Request, status: number, code: string, message: string, details?: unknown) {
  return v1Response(request, null, status, { code, message, ...(details === undefined ? {} : { details }) })
}

const controls = /[\u0000-\u001F\u007F]/
const bodyControls = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
const line = (max: number) => z.string().trim().min(1).max(max).refine((value) => !controls.test(value))
const block = (max: number) => z.string().trim().min(1).max(max).refine((value) => !bodyControls.test(value))
const id = z.union([z.int().positive(), z.string().regex(/^[1-9]\d{0,9}$/)]).transform(Number)

const userInput = z.strictObject({
  phone: z.string().trim().max(32),
  password: z.string().min(8).max(72),
  username: line(30).optional(),
  displayName: line(60).optional(),
})

const noteInput = z.strictObject({
  knowledgeBaseId: id,
  title: line(200),
  summary: line(500),
  body: block(200_000),
  audience: z.enum(['public', 'members']).default('public'),
  status: z.enum(['draft', 'published']).default('published'),
  position: z.int().positive().max(1_000_000).optional(),
})

const commentInput = z.strictObject({
  noteId: id,
  body: block(5_000),
  authorId: id.optional(),
  authorName: line(60).optional(),
})

async function json(request: Request): Promise<unknown> {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (type !== 'application/json') throw new SyntaxError('Expected application/json')
  return request.json().catch(() => {
    throw new SyntaxError('Invalid JSON body')
  })
}

function viewUser(user: User) {
  return {
    id: user.id,
    phone: user.phone ?? null,
    username: user.username ?? null,
    displayName: user.displayName ?? null,
    role: user.role,
  }
}

function noteVisibility(base: KnowledgeBase, status: string, audience: string) {
  if (status !== 'published') return { visibility: 'draft' as const, note: '笔记仍是草稿，读者不可见。' }
  if (!base.effectiveVersion) return { visibility: 'unpublished' as const, note: '知识库还没有已发布的商品版本。' }
  if (base.restricted) return { visibility: 'restricted' as const, note: '知识库当前被限制阅读。' }
  return audience === 'public'
    ? { visibility: 'public' as const, note: '无需购买即可阅读。' }
    : { visibility: 'members' as const, note: '需要 30 天或 365 天阅读授权。' }
}

async function createUser(request: Request) {
  const input = userInput.parse(await json(request))
  const phone = normalizePhone(input.phone)
  if (!phone) {
    return fail(request, 400, 'VALIDATION_FAILED', 'phone must be a mainland China mobile number')
  }
  if (input.username && !isUsernameAvailableFormat(input.username)) {
    return fail(request, 400, 'VALIDATION_FAILED', 'username must be 2-30 letters, digits or underscores')
  }

  const payload = await cms()
  const email = phoneEmail(phone)
  const existing = await payload.find({
    collection: 'users',
    depth: 0,
    limit: 1,
    where: { or: [{ phone: { equals: phone } }, { email: { equals: email } }] },
  })
  if (existing.docs.length) {
    return fail(request, 409, 'CONFLICT', 'A user with this phone already exists')
  }

  const user = await payload.create({
    collection: 'users',
    overrideAccess: true,
    depth: 0,
    data: {
      email,
      phone,
      password: input.password,
      role: 'reader',
      disabled: false,
      creatorRequested: false,
      ...(input.username ? { username: input.username } : {}),
      ...(input.displayName ? { displayName: input.displayName } : {}),
    },
  })
  return v1Response(request, { user: viewUser(user) }, 201)
}

async function createNote(request: Request) {
  const input = noteInput.parse(await json(request))
  const payload = await cms()
  const base = await payload.findByID({
    collection: 'knowledge-bases',
    id: input.knowledgeBaseId,
    depth: 0,
    disableErrors: true,
  })
  if (!base) return fail(request, 404, 'NOT_FOUND', 'Knowledge base not found')

  let position = input.position
  if (position === undefined) {
    const latest = await payload.find({
      collection: 'notes',
      depth: 0,
      limit: 1,
      sort: '-position',
      where: { base: { equals: base.id } },
    })
    position = (latest.docs[0]?.position ?? 0) + 1
  }

  const note = await payload.create({
    collection: 'notes',
    overrideAccess: true,
    depth: 0,
    data: {
      base: base.id,
      title: input.title,
      summary: input.summary,
      body: input.body,
      audience: input.audience,
      status: input.status,
      position,
      restricted: false,
      ...(input.status === 'published' ? { publishedAt: new Date().toISOString() } : {}),
    },
  })
  return v1Response(request, {
    note: {
      id: note.id,
      knowledgeBaseId: base.id,
      title: note.title,
      audience: note.audience,
      status: note.status,
      position: note.position,
      ...noteVisibility(base, input.status, input.audience),
    },
  }, 201)
}

type CommentRow = {
  id: number
  noteId: number
  authorId: number | null
  authorName: string
  body: string
  status: string
  createdAt: string
}

const commentColumns =
  'id, note_id AS noteId, author_id AS authorId, author_name AS authorName, body, status, created_at AS createdAt'

async function createComment(request: Request) {
  const input = commentInput.parse(await json(request))
  const payload = await cms()
  const note = await payload.findByID({ collection: 'notes', id: input.noteId, depth: 0, disableErrors: true })
  if (!note) return fail(request, 404, 'NOT_FOUND', 'Note not found')

  let authorId: number | null = null
  let authorName = input.authorName
  if (input.authorId !== undefined) {
    const author = await payload.findByID({
      collection: 'users',
      id: input.authorId,
      depth: 0,
      disableErrors: true,
    })
    if (!author || author.disabled) return fail(request, 400, 'VALIDATION_FAILED', 'Author is not available')
    authorId = author.id
    authorName = author.displayName?.trim() || author.username || input.authorName
  }
  if (!authorName) {
    return fail(request, 400, 'VALIDATION_FAILED', 'authorName is required when authorId is omitted')
  }

  const db = await database()
  const result = await db
    .prepare('INSERT INTO comments (note_id, author_id, author_name, body) VALUES (?, ?, ?, ?)')
    .bind(note.id, authorId, authorName, input.body)
    .run()
  const row = await db
    .prepare(`SELECT ${commentColumns} FROM comments WHERE id = ?`)
    .bind(Number(result.meta.last_row_id))
    .first<CommentRow>()
  return v1Response(request, { comment: row }, 201)
}

async function listComments(request: Request) {
  const params = new URL(request.url).searchParams
  const noteId = id.parse(params.get('noteId'))
  const page = z.coerce.number().int().min(1).max(10_000).default(1).parse(params.get('page') ?? undefined)
  const limit = z.coerce.number().int().min(1).max(100).default(50).parse(params.get('limit') ?? undefined)

  const payload = await cms()
  const note = await payload.findByID({ collection: 'notes', id: noteId, depth: 0, disableErrors: true })
  if (!note) return fail(request, 404, 'NOT_FOUND', 'Note not found')

  const db = await database()
  const total = await db
    .prepare('SELECT COUNT(*) AS total FROM comments WHERE note_id = ?')
    .bind(noteId)
    .first<{ total: number }>()
  const rows = await db
    .prepare(`SELECT ${commentColumns} FROM comments WHERE note_id = ? ORDER BY created_at, id LIMIT ? OFFSET ?`)
    .bind(noteId, limit, (page - 1) * limit)
    .all<CommentRow>()
  return v1Response(request, rows.results, 200, null, { page, limit, total: Number(total?.total ?? 0) })
}

export async function integrationRequest(request: Request, segments: string[]) {
  const key = keyStatus(request)
  if (key === 'missing') {
    return fail(request, 503, 'SERVICE_UNAVAILABLE', 'Integration API key is missing or too short')
  }
  if (key === 'invalid') {
    return fail(request, 401, 'UNAUTHORIZED', 'Invalid API key')
  }

  const [resource, extra] = segments
  if (!resource || extra !== undefined) {
    return fail(request, 404, 'NOT_FOUND', 'Unknown endpoint')
  }

  try {
    switch (resource) {
      case 'users':
        if (request.method !== 'POST') return fail(request, 405, 'METHOD_NOT_ALLOWED', 'Use POST')
        return await createUser(request)
      case 'notes':
        if (request.method !== 'POST') return fail(request, 405, 'METHOD_NOT_ALLOWED', 'Use POST')
        return await createNote(request)
      case 'comments':
        if (request.method === 'POST') return await createComment(request)
        if (request.method === 'GET') return await listComments(request)
        return fail(request, 405, 'METHOD_NOT_ALLOWED', 'Use GET or POST')
      default:
        return fail(request, 404, 'NOT_FOUND', 'Unknown endpoint')
    }
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return fail(request, 400, 'VALIDATION_FAILED', 'Invalid parameters or JSON body')
    }
    console.error('[integration-api]', error instanceof Error ? error.message : 'Unknown error')
    return fail(request, 500, 'INTERNAL_ERROR', 'Unable to complete the request')
  }
}
