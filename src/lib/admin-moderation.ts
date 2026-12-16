import 'server-only'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { orderResponse as respond } from '@/lib/account-api'
import { database } from '@/lib/cms'

type Row = Record<string, string | number | null>
const isRead = (request: Request) => request.method === 'GET' || request.method === 'HEAD'
const actorCheck = "EXISTS (SELECT 1 FROM users WHERE id = ? AND role = 'admin' AND disabled = 0)"

// In the D1 batch the event immediately follows the write it describes.
export function audit(db: D1Database, actor: number, action: string, target: string, reason?: string) {
  return db.prepare(`INSERT INTO audit_events (actor_id, action, target, reason)
    SELECT ?, ?, ?, ? WHERE changes() = 1`).bind(actor, action, target, reason || null)
}

function text(limit: number) {
  return z.string().trim().min(1).max(limit).refine((s) => !/\p{Cc}/u.test(s))
}

const reason = z.string().trim().min(1).max(500)
const nullable = (schema: z.ZodType<string>) => schema.or(z.literal('')).nullable().transform((s) => s || null).optional()
const categoryFields = z.strictObject({
  name: text(64),
  slug: z.string().trim().max(128).regex(/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u).refine((s) => s === s.toLowerCase()),
  color: nullable(z.string().trim().regex(/^#[0-9a-fA-F]{6}$/)),
  icon: nullable(text(64)), description: nullable(text(500)),
  isActive: z.boolean().optional(), sortOrder: z.int().nonnegative().optional(),
})
const createCategory = categoryFields.extend({ reason })
const deleteCategory = z.strictObject({ id: z.uuid(), reason })
const patchCategory = categoryFields.partial().extend({ id: z.uuid(), reason: reason.optional() })
  .refine(({ id: _id, reason, ...fields }) => {
    const keys = Object.keys(fields)
    return keys.length > 0 && (!!reason || keys.every((key) => key === 'sortOrder'))
  })

const references = 'SELECT 1 FROM knowledge_bases WHERE categories.name = knowledge_bases.category'
const categories = `SELECT id, name, slug, description, icon, color, sort_order AS sortOrder,
  is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt, 0 AS postCount,
  (SELECT COUNT(*) FROM knowledge_bases WHERE categories.name = knowledge_bases.category) AS kbCount
  FROM categories`
const category = (row: Row) => ({ ...row, isActive: Boolean(row.isActive) })

export async function categoriesRequest(request: Request, actor: number) {
  const db = await database()
  if (isRead(request)) {
    const rows = await db.prepare(`${categories} ORDER BY sort_order, name`).all<Row>()
    return respond({ categories: rows.results.map(category) })
  }
  const body: unknown = await request.json().catch(() => null)
  const now = new Date().toISOString()
  let id: string
  let note: string | undefined
  let action: 'create' | 'update' | 'delete'
  let write: D1PreparedStatement
  if (request.method === 'POST') {
    const data = createCategory.parse(body)
    action = 'create'
    id = crypto.randomUUID()
    note = data.reason
    write = db.prepare(`INSERT INTO categories (id, name, slug, description, icon, color, is_active, sort_order)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${actorCheck} ON CONFLICT DO NOTHING`)
      .bind(id, data.name, data.slug, data.description ?? null, data.icon ?? null, data.color || '#10b981',
        data.isActive === false ? 0 : 1, data.sortOrder ?? 0, actor)
  } else if (request.method === 'DELETE') {
    const data = deleteCategory.parse(body)
    action = 'delete'
    id = data.id
    note = data.reason
    write = db.prepare(`DELETE FROM categories WHERE id = ? AND ${actorCheck} AND NOT EXISTS (${references})`)
      .bind(id, actor)
  } else {
    const { id: key, reason, ...fields } = patchCategory.parse(body)
    action = 'update'
    id = key
    note = reason
    const columns = { name: 'name', slug: 'slug', description: 'description', color: 'color', icon: 'icon',
      isActive: 'is_active', sortOrder: 'sort_order' }
    const keys = Object.keys(fields) as (keyof typeof columns)[]
    const set = keys.map((field) => `${columns[field]} = ?`).join(', ')
    const values = keys.map((field) => typeof fields[field] === 'boolean' ? Number(fields[field]) : fields[field])
    // Category names are part of immutable approved versions. Never cascade a directory edit.
    write = db.prepare(`UPDATE OR IGNORE categories SET ${set}, updated_at = ? WHERE id = ? AND ${actorCheck}
      AND (? IS NULL OR name = ? COLLATE BINARY OR NOT EXISTS (${references}))`)
      .bind(...values, now, id, actor, fields.name ?? null, fields.name ?? null)
  }
  const [result, , current] = await db.batch<Row>([
    write, audit(db, actor, `admin.category.${action}`, `category:${id}`, note),
    db.prepare(`${categories} WHERE id = ?`).bind(id),
  ])
  const row = current.results[0]
  if (!result.meta.changes) {
    if (!row && action !== 'create') return respond({ error: '分类不存在。' }, 404)
    return respond({ error: '分类名称或标识已占用，或该分类仍被知识库引用。' }, 409)
  }
  revalidatePath('/')
  revalidatePath('/api/discovery')
  if (action === 'delete') return respond({ success: true, affectedReferenceCount: 0 })
  return respond({ category: category(row) }, action === 'create' ? 201 : 200)
}

const status = z.enum(['PENDING', 'REVIEWED', 'RESOLVED', 'DISMISSED'])
const decision = z.strictObject({
  id: z.uuid(), status, reviewNote: z.string().trim().max(1000).nullish(), takedown: z.boolean().optional(),
}).refine((item) => !item.takedown || (item.status === 'RESOLVED' && !!item.reviewNote))

const reportQuery = z.object({
  status: status.optional(), targetType: z.enum(['USER', 'KNOWLEDGE_NOTE']).optional(),
  reason: z.enum(['SPAM', 'HARASSMENT', 'HATE_SPEECH', 'VIOLENCE', 'NUDITY', 'COPYRIGHT', 'OTHER']).optional(),
  severity: z.enum(['low', 'medium', 'high']).optional(), search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().max(100_000).optional(),
  pageSize: z.coerce.number().int().positive().max(50).optional(),
})

const reportFields = `r.id, r.reporter_id, r.target_type, r.target_id, r.reason, r.description,
  r.status, r.reviewed_at, r.review_note, r.created_at, r.updated_at`

async function listReports(db: D1Database, request: Request) {
  const params = new URL(request.url).searchParams
  const query = reportQuery.parse(Object.fromEntries(params))
  const paginated = !!(query.page || query.pageSize)
  const page = query.page ?? 1
  const pageSize = paginated ? query.pageSize ?? 20 : 500
  const filters = ['1']
  const bindings: string[] = []
  for (const [sql, value] of [
    ['r.status = ?', query.status], ['r.target_type = ?', query.targetType], ['r.reason = ?', query.reason],
    ['instr(lower(r.description), lower(?)) > 0', query.search],
    [`CASE WHEN r.reason IN ('HATE_SPEECH','VIOLENCE','NUDITY') THEN 'high'
      WHEN r.reason IN ('SPAM','HARASSMENT') THEN 'medium' ELSE 'low' END = ?`, query.severity],
  ] as const) {
    if (value) { filters.push(sql); bindings.push(value) }
  }
  const where = filters.join(' AND ')
  const [rows, summary] = await db.batch<Row>([
    db.prepare(`SELECT ${reportFields}, reporter.username AS reporterName, reporter.display_name AS reporterDisplay,
      COALESCE(n.id, u.id) AS matched, COALESCE(n.title, u.display_name, u.username) AS preview,
      u.username, u.disabled, n.status AS noteStatus FROM reports r JOIN users reporter ON reporter.id = r.reporter_id
      LEFT JOIN notes n ON r.target_type = 'KNOWLEDGE_NOTE' AND n.id = r.target_id
      LEFT JOIN users u ON r.target_type = 'USER' AND u.id = r.target_id
      WHERE ${where} ORDER BY r.created_at DESC, r.id LIMIT ? OFFSET ?`)
      .bind(...bindings, pageSize, (page - 1) * pageSize),
    db.prepare(`SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'PENDING') AS totalPending,
      COUNT(*) FILTER (WHERE status = 'DISMISSED' AND date(reviewed_at, '+8 hours') = date('now', '+8 hours')) AS approvedToday,
      COUNT(*) FILTER (WHERE status IN ('RESOLVED','REVIEWED') AND date(reviewed_at, '+8 hours') = date('now', '+8 hours')) AS rejectedToday
      FROM reports r WHERE ${where}`).bind(...bindings),
  ])
  const reports = rows.results.map(({ reporterName, reporterDisplay, matched, preview, username, disabled, noteStatus, ...row }) => ({
    ...row, reporter: { id: row.reporter_id, username: reporterName, display_name: reporterDisplay },
    target: { exists: !!matched, deleted: !matched || !!disabled || noteStatus === 'withdrawn', preview, username },
  }))
  const { total, totalPending, approvedToday, rejectedToday } = summary.results[0]
  const stats = { totalPending, approvedToday, rejectedToday, todayReviewed: Number(approvedToday) + Number(rejectedToday) }
  const pagination = { page, pageSize, total, totalPages: Math.max(1, Math.ceil(Number(total) / pageSize)) }
  return respond({ reports, stats, ...(paginated ? { pagination } : {}) })
}

type Review = { id: string; status: z.infer<typeof status> } & (
  | { kind: 'internal'; takedown?: boolean; reviewNote?: string | null }
  | { kind: 'order' | 'note'; expected: 'PENDING' | 'REVIEWED'; reply: string }
)

export function reviewStatements(db: D1Database, actor: number, now: string, review: Review) {
  const { id, status, kind } = review
  const table = kind === 'order' ? 'order_support' : 'reports'
  const target = kind === 'order' ? 'order_support' : 'report'
  const guard = [`id = ? AND status IN ('PENDING', 'REVIEWED') AND ${actorCheck}`]
  const params: (string | number)[] = [id, actor]
  if (kind === 'internal') {
    if (review.takedown) guard.push(`target_type = 'KNOWLEDGE_NOTE' AND EXISTS (
      SELECT 1 FROM notes WHERE notes.id = reports.target_id AND notes.status = 'withdrawn')`)
  } else {
    guard.push('status = ? AND reporter_id <> ?')
    params.push(review.expected, actor)
    if (kind === 'note') guard.push("target_type = 'KNOWLEDGE_NOTE'")
  }
  const commands = [db.prepare(`UPDATE ${table} SET status = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?
    ${kind === 'internal' ? ', review_note = ?' : ''} WHERE ${guard.join(' AND ')}`)
    .bind(status, actor, status === 'PENDING' ? null : now, now,
      ...(kind === 'internal' ? [review.reviewNote || null] : []), ...params)]
  if (kind !== 'internal') {
    commands.push(db.prepare(`INSERT INTO support_replies (${target}_id, status, reply, created_at)
      SELECT ?, ?, ?, ? WHERE changes() = 1`).bind(id, status, review.reply, now))
  }
  commands.push(audit(db, actor, `${target}.${status.toLowerCase()}`, `${target}:${id}`,
    kind === 'internal' ? review.reviewNote || undefined : undefined))
  return commands
}

export async function reportsRequest(request: Request, actor: number) {
  const db = await database()
  if (isRead(request)) return listReports(db, request)
  const { id, status, reviewNote, takedown } = decision.parse(await request.json().catch(() => null))
  const now = new Date().toISOString()
  const eligible = `id = ? AND status IN ('PENDING', 'REVIEWED') AND ${actorCheck}`
  const commands: D1PreparedStatement[] = []
  if (takedown) {
    commands.push(
      db.prepare(`UPDATE notes SET status = 'withdrawn', withdrawn_at = ?, updated_at = ? WHERE status = 'published'
        AND id IN (SELECT target_id FROM reports WHERE ${eligible} AND target_type = 'KNOWLEDGE_NOTE')`)
        .bind(now, now, id, actor),
      db.prepare(`INSERT INTO audit_events (actor_id, action, target, reason)
        SELECT ?, 'note.withdrawn', 'note:' || target_id, ? FROM reports WHERE id = ? AND changes() = 1`)
        .bind(actor, reviewNote ?? null, id),
    )
  }
  commands.push(
    ...reviewStatements(db, actor, now, { kind: 'internal', id, status, reviewNote, takedown }),
    db.prepare(`SELECT ${reportFields} FROM reports r WHERE r.id = ?`).bind(id),
  )
  const results = await db.batch<Row>(commands)
  const report = results.at(-1)?.results[0]
  if (!report) return respond({ error: '举报不存在。' }, 404)
  if (!results.at(-3)?.meta.changes) {
    if (report.status === status && (status === 'RESOLVED' || status === 'DISMISSED')) return respond({ report })
    return respond({ error: '举报已处理，或当前对象无法撤回。' }, 409)
  }
  if (takedown) {
    revalidatePath(`/kb-note/${report.target_id}`)
    revalidatePath('/admin/kbs')
  }
  revalidatePath('/admin/content-review')
  return respond({ report })
}
