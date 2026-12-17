import { z } from 'zod'
export const actorCheck = "EXISTS (SELECT 1 FROM users WHERE id = ? AND role = 'admin' AND disabled = 0)"

// In the D1 batch the event immediately follows the write it describes.
export function audit(db: D1Database, actor: number, action: string, target: string, reason?: string) {
  return db.prepare(`INSERT INTO audit_events (actor_id, action, target, reason)
    SELECT ?, ?, ?, ? WHERE changes() = 1`).bind(actor, action, target, reason || null)
}

export const status = z.enum(['PENDING', 'REVIEWED', 'RESOLVED', 'DISMISSED'])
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
