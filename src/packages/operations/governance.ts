import 'server-only'
import { database } from '@/packages/storage/server'

// Only these fixed statements may change state. The same predicate gates the audit row and
// the mutation inside a single D1 transaction, so duplicate or stale submissions do neither.
const applicant = "role = 'reader' AND disabled = 0 AND creator_requested = 1"
const changes = {
  'creator.approved': ['users', 'user', `${applicant} AND EXISTS (
    SELECT 1 FROM creator_terms WHERE creator_id=users.id)`, "role = 'creator', creator_requested = 0"],
  'creator.rejected': ['users', 'user', applicant, 'creator_requested = 0'],
  'user.disabled': ['users', 'user', "role <> 'admin' AND disabled = 0", 'disabled = 1'],
  'user.enabled': ['users', 'user', `role <> 'admin' AND disabled = 1
    AND email NOT LIKE '%@deleted.openknowbase.invalid'
    AND (COALESCE(phone,'') <> '' OR (email NOT LIKE '%.invalid' AND EXISTS (
      SELECT 1 FROM audit_events a WHERE a.actor_id=users.id AND a.target='user:' || users.id
        AND a.action IN ('account.register.email','account.register.google','account.register.apple')
    )))`, 'disabled = 0'],
  'sale.blocked': ['knowledge_bases', 'knowledge-base', 'sale_blocked = 0', "sale_blocked = 1, sale_status = 'stopped'"],
  'sale.unblocked': ['knowledge_bases', 'knowledge-base', 'sale_blocked = 1', 'sale_blocked = 0'],
  'base.restricted': ['knowledge_bases', 'knowledge-base', 'restricted = 0', 'restricted = 1'],
  'base.restored': ['knowledge_bases', 'knowledge-base', 'restricted = 1', 'restricted = 0'],
  'note.restricted': ['notes', 'note', 'restricted = 0', 'restricted = 1'],
  'note.restored': ['notes', 'note', 'restricted = 1', 'restricted = 0'],
} as const

export async function govern(actor: number, command: keyof typeof changes, id: number, reason: string) {
  const [table, target, condition, update] = changes[command]
  const guard = `id = ? AND ${condition} AND EXISTS (
    SELECT 1 FROM users AS actor WHERE actor.id = ? AND actor.role = 'admin' AND actor.disabled = 0
  )`
  const db = await database()
  const operations = [
    db.prepare(`INSERT INTO audit_events (actor_id, action, target, reason)
      SELECT ?, ?, ?, ? FROM ${table} WHERE ${guard}`)
      .bind(actor, command, `${target}:${id}`, reason, id, actor),
  ]
  if (command === 'user.disabled') {
    operations.push(db.prepare(`DELETE FROM users_sessions WHERE _parent_id IN
      (SELECT id FROM users WHERE ${guard})`).bind(id, actor))
  }
  operations.push(db.prepare(`UPDATE ${table} SET ${update}, updated_at = ? WHERE ${guard}`)
    .bind(new Date().toISOString(), id, actor))
  const result = await db.batch(operations)
  return result.at(-1)?.meta.changes === 1
}

export function isGovernanceCommand(value: string): value is keyof typeof changes {
  return Object.hasOwn(changes, value)
}
