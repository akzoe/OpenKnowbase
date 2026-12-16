import 'server-only'
import { z } from 'zod'
import { audit, reviewStatements } from '@/lib/admin-moderation'
import { requireRole, requireUser } from '@/lib/auth'
import { database } from '@/lib/cms'
import { noteAccess } from '@/lib/reading'

export const orderReasons = { SERVICE: '订单售后', APPEAL: '订单申诉' }
export const noteReasons = {
  COPYRIGHT: '侵犯版权', SPAM: '垃圾信息', HARASSMENT: '骚扰', HATE_SPEECH: '仇恨言论',
  VIOLENCE: '暴力内容', NUDITY: '裸露内容', OTHER: '其他问题',
}
export const supportStatuses = { PENDING: '待受理', REVIEWED: '已受理', RESOLVED: '已办结', DISMISSED: '已驳回' }
type Status = keyof typeof supportStatuses
const message = z.string().trim().min(1).max(500)
const targetSchema = z.union([
  z.strictObject({ order: z.string().regex(/^[A-Za-z0-9-]{1,128}$/) }),
  z.strictObject({ note: z.string().regex(/^[1-9]\d{0,15}$/).refine((id) => Number.isSafeInteger(Number(id))) }),
])

export function parseSupportTarget({ order, note }: { order?: unknown; note?: unknown }) {
  return targetSchema.safeParse({ ...(order != null && { order }), ...(note != null && { note }) }).data
}

type Target = z.infer<typeof targetSchema>

async function findTarget(db: D1Database, reader: number, target: Target) {
  if ('order' in target) {
    const order = await db.prepare('SELECT id, title, reference FROM orders WHERE buyer_id = ? AND reference = ?')
      .bind(reader, target.order).first<{ id: number; title: string; reference: string }>()
    return order && { kind: 'order' as const, ...order }
  }
  const id = Number(target.note)
  const access = await noteAccess(id)
  if (!access || access.readerId !== reader || access.kind === 'temporarily_restricted' || access.note.status === 'draft') return null
  return { kind: 'note' as const, id, title: access.title, updatedAt: access.note.updatedAt }
}

export async function submitSupport(form: FormData) {
  const reader = await requireUser('/support')
  const target = parseSupportTarget({ order: form.get('order'), note: form.get('note') })
  const description = message.safeParse(form.get('description')).data
  const reason = form.get('reason')
  if (!target || !description || typeof reason !== 'string' || !Object.hasOwn('order' in target ? orderReasons : noteReasons, reason)) {
    return 'invalid'
  }
  const db = await database()
  const item = await findTarget(db, reader.id, target)
  if (!item) return 'unavailable'
  const id = crypto.randomUUID()
  const write = item.kind === 'order'
    ? db.prepare(`INSERT INTO order_support (id, reporter_id, order_id, reason, description)
        SELECT ?, u.id, o.id, ?, ? FROM orders o JOIN users u ON u.id = o.buyer_id
        WHERE o.id = ? AND o.reference = ? AND u.id = ? AND u.disabled = 0 ON CONFLICT DO NOTHING`)
      .bind(id, reason, description, item.id, item.reference, reader.id)
    : db.prepare(`INSERT INTO reports (id, reporter_id, target_type, target_id, reason, description)
        SELECT ?, u.id, 'KNOWLEDGE_NOTE', n.id, ?, ? FROM notes n JOIN knowledge_bases b ON b.id = n.base_id
        JOIN users u ON u.id = ? AND u.disabled = 0
        WHERE n.id = ? AND n.updated_at = ? AND n.status <> 'draft' AND n.restricted = 0 AND b.restricted = 0
          AND b.effective_version_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM reports WHERE reporter_id = u.id AND target_type = 'KNOWLEDGE_NOTE'
              AND target_id = n.id AND reason = ? AND status IN ('PENDING','REVIEWED'))`)
      .bind(id, reason, description, reader.id, item.id, item.updatedAt, reason)
  const entity = item.kind === 'order' ? 'order_support' : 'report'
  const [created] = await db.batch([write, audit(db, reader.id, `${entity}.create`, `${entity}:${id}`, reason)])
  return created.meta.changes === 1 ? 'submitted' : 'unchanged'
}

const feedback = z.object({
  kind: z.enum(['order', 'note']), id: z.uuid(), expected: z.enum(['PENDING', 'REVIEWED']),
  status: z.enum(['REVIEWED', 'RESOLVED', 'DISMISSED']), reply: message,
}).refine(({ status, expected }) => status !== expected)

export async function replyToSupport(form: FormData) {
  const actor = await requireRole('admin', '/admin/support')
  const decision = feedback.safeParse({ kind: form.get('kind'), id: form.get('id'), expected: form.get('expected'),
    status: form.get('command'), reply: form.get('reason') })
  if (!decision.success) return 'invalid'
  const db = await database()
  const [updated] = await db.batch(reviewStatements(db, actor.id, new Date().toISOString(), decision.data))
  return updated.meta.changes === 1 ? 'saved' : 'failed'
}

type Reply = { status: Status; text: string; at: string }
type Ticket = {
  id: string; kind: 'order' | 'note'; reference: string; status: Status; reason: string
  description: string | null; createdAt: string; replies: string; reporter?: number
}

const pageSize = 12
async function tickets(db: D1Database, page: number, scope: { reader: number } | { view: string; q: string }) {
  const reader = 'reader' in scope
  const filters: string[] = []
  const values: (string | number)[] = []
  if (reader) {
    filters.push('reporter = ?')
    values.push(scope.reader)
  } else {
    if (Object.hasOwn(supportStatuses, scope.view)) {
      filters.push('status = ?')
      values.push(scope.view)
    }
    if (scope.q) {
      filters.push('(reference = ? OR id = ?)')
      values.push(scope.q, scope.q)
    }
  }
  const source = `WITH tickets AS (
    SELECT t.id, 'order' AS kind, o.reference, t.reporter_id AS reporter, t.status, t.reason,
      t.description, t.created_at AS createdAt FROM order_support t
      JOIN orders o ON o.id = t.order_id AND o.buyer_id = t.reporter_id
    UNION ALL
    SELECT id, 'note', CAST(target_id AS TEXT), reporter_id, status, reason, description, created_at
      FROM reports WHERE target_type = 'KNOWLEDGE_NOTE'
  ), records AS (SELECT * FROM tickets ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''})`
  const [rows, count] = await db.batch<Ticket & { total: number }>([
    db.prepare(`${source} SELECT id, kind, reference, status, reason, description, createdAt,
      ${reader ? '' : 'reporter,'}
      (SELECT json_group_array(json_object('status', status, 'text', reply, 'at', created_at) ORDER BY id)
        FROM support_replies WHERE (r.kind = 'order' AND order_support_id = r.id)
          OR (r.kind = 'note' AND report_id = r.id)) AS replies
      FROM records r ORDER BY createdAt DESC, id LIMIT ? OFFSET ?`)
      .bind(...values, pageSize, (page - 1) * pageSize),
    db.prepare(`${source} SELECT COUNT(*) AS total FROM records`).bind(...values),
  ])
  const totalDocs = count.results[0].total
  const docs = rows.results.map(({ replies, ...ticket }) => ({ ...ticket, replies: JSON.parse(replies) as Reply[] }))
  return { docs, totalDocs, totalPages: Math.max(1, Math.ceil(totalDocs / pageSize)) }
}

export async function readerSupport(target: Target | undefined, page: number) {
  const path = target ? `/support?${new URLSearchParams(target)}` : '/support'
  const user = await requireUser(path)
  const db = await database()
  const [item, history] = await Promise.all([
    target ? findTarget(db, user.id, target) : null,
    tickets(db, page, { reader: user.id }),
  ])
  return { item, history }
}

export async function adminSupport({ page, view, q }: { page: number; view: string; q: string }) {
  await requireRole('admin', '/admin/support')
  return tickets(await database(), page, { view, q })
}

export type SupportTicket = Awaited<ReturnType<typeof tickets>>['docs'][number]
