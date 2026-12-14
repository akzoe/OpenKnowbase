'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireRole } from '@/lib/auth'
import { database } from '@/lib/cms'
import { refundOrder } from '@/lib/commerce'
import { reviewVersion } from '@/lib/creator'

type Section = 'users' | 'kbs' | 'orders' | 'content-review'

function field(data: FormData, name: string) {
  const value = data.get(name)
  return typeof value === 'string' ? value.trim() : ''
}

function finish(section: Section, data: FormData, result: 'saved' | 'invalid' | 'failed'): never {
  const path = `/admin/${section}`
  const query = new URLSearchParams({ result })
  for (const name of ['view', 'page', 'q']) {
    const value = field(data, name)
    if (value && value.length <= 100) query.set(name, value)
  }
  if (result === 'saved') {
    revalidatePath(path)
    if (section !== 'content-review') revalidatePath('/admin/content-review')
    if (section === 'orders' || section === 'kbs') revalidatePath('/account/library')
    if (section === 'orders') revalidatePath('/account/orders')
    if (section === 'kbs' || section === 'content-review') revalidatePath('/')
  }
  redirect(`${path}?${query}`)
}

// Only these fixed statements may change state. The same predicate gates the audit row and
// the mutation inside a single D1 transaction, so duplicate or stale submissions do neither.
const applicant = "role = 'reader' AND disabled = 0 AND creator_requested = 1"
const changes = {
  'creator.approved': ['users', 'user', applicant, "role = 'creator', creator_requested = 0"],
  'creator.rejected': ['users', 'user', applicant, 'creator_requested = 0'],
  'user.disabled': ['users', 'user', "role <> 'admin' AND disabled = 0", 'disabled = 1'],
  'user.enabled': ['users', 'user', "role <> 'admin' AND disabled = 1 AND phone IS NOT NULL AND phone <> ''", 'disabled = 0'],
  'sale.blocked': ['knowledge_bases', 'knowledge-base', 'sale_blocked = 0', "sale_blocked = 1, sale_status = 'stopped'"],
  'sale.unblocked': ['knowledge_bases', 'knowledge-base', 'sale_blocked = 1', 'sale_blocked = 0'],
  'base.restricted': ['knowledge_bases', 'knowledge-base', 'restricted = 0', 'restricted = 1'],
  'base.restored': ['knowledge_bases', 'knowledge-base', 'restricted = 1', 'restricted = 0'],
  'note.restricted': ['notes', 'note', 'restricted = 0', 'restricted = 1'],
  'note.restored': ['notes', 'note', 'restricted = 1', 'restricted = 0'],
} as const

async function govern(actor: number, command: keyof typeof changes, id: number, reason: string) {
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

export async function governanceAction(data: FormData) {
  const actor = await requireRole('admin')
  const command = field(data, 'command')
  const section = command.startsWith('user.') || command.startsWith('creator.') ? 'users' : 'kbs'
  const reason = field(data, 'reason')
  const id = Number(field(data, 'id'))
  if (!Object.hasOwn(changes, command) || !Number.isSafeInteger(id) || id < 1 || !reason || reason.length > 500) {
    finish(section, data, 'invalid')
  }
  let changed = false
  try {
    changed = await govern(actor.id, command as keyof typeof changes, id, reason)
  } catch {
    finish(section, data, 'failed')
  }
  finish(section, data, changed ? 'saved' : 'failed')
}

export async function reviewAction(data: FormData) {
  await requireRole('admin')
  const id = Number(field(data, 'id'))
  const decision = field(data, 'command')
  const reason = field(data, 'reason')
  if (!Number.isSafeInteger(id) || id < 1 || (decision !== 'approved' && decision !== 'rejected') ||
      (decision === 'rejected' && !reason) || reason.length > 500) {
    finish('content-review', data, 'invalid')
  }
  try {
    await reviewVersion(id, decision, reason)
  } catch {
    finish('content-review', data, 'failed')
  }
  finish('content-review', data, 'saved')
}

export async function refundAction(data: FormData) {
  await requireRole('admin')
  const reference = field(data, 'id')
  const reason = field(data, 'reason')
  if (field(data, 'command') !== 'refund' || !/^[a-zA-Z0-9-]{1,128}$/.test(reference) || !reason || reason.length > 500) {
    finish('orders', data, 'invalid')
  }
  try {
    await refundOrder(reference, reason)
  } catch {
    finish('orders', data, 'failed')
  }
  finish('orders', data, 'saved')
}
