'use server'

import { reportTransactionFailure } from '@/lib/transaction-log'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireRole } from '@/lib/auth'
import { database } from '@/lib/cms'
import { refundOrder } from '@/lib/commerce'
import { reviewVersion } from '@/lib/creator'
import { reconcileOrder, reviewRefund } from '@/lib/transactions'

type Section = 'users' | 'kbs' | 'orders' | 'content-review'

function field(data: FormData, name: string) {
  const value = data.get(name)
  return typeof value === 'string' ? value.trim() : ''
}

function finish(section: Section, data: FormData, result: 'saved' | 'invalid' | 'failed') {
  const path = `/admin/${section}`
  const query = new URLSearchParams({ result })
  for (const name of ['view', 'page', 'q']) {
    const value = field(data, name)
    if (value && value.length <= 100) query.set(name, value)
  }
  if (result === 'saved' || (section === 'orders' && result === 'failed')) {
    revalidatePath(path)
    if (section !== 'content-review') revalidatePath('/admin/content-review')
    if (section === 'orders' || section === 'kbs') revalidatePath('/account/library')
    if (section === 'orders') {
      revalidatePath('/account/orders')
      revalidatePath('/payment/qr')
    }
    if (section === 'kbs' || section === 'content-review') revalidatePath('/')
  }
  if (result !== 'saved') return result
  redirect(`${path}?${query}`)
}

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
    return finish(section, data, 'invalid')
  }
  let changed = false
  try {
    changed = await govern(actor.id, command as keyof typeof changes, id, reason)
  } catch {
    return finish(section, data, 'failed')
  }
  return finish(section, data, changed ? 'saved' : 'failed')
}

export async function reviewAction(data: FormData) {
  await requireRole('admin')
  const id = Number(field(data, 'id'))
  const decision = field(data, 'command')
  const reason = field(data, 'reason')
  if (!Number.isSafeInteger(id) || id < 1 || (decision !== 'approved' && decision !== 'rejected') ||
      (decision === 'rejected' && !reason) || reason.length > 500) {
    return finish('content-review', data, 'invalid')
  }
  try {
    await reviewVersion(id, decision, reason)
  } catch {
    return finish('content-review', data, 'failed')
  }
  return finish('content-review', data, 'saved')
}

export async function refundAction(data: FormData) {
  await requireRole('admin')
  const reference = field(data, 'id')
  const reason = field(data, 'reason')
  const command = field(data, 'command')
  if ((command !== 'refund' && command !== 'approve' && command !== 'reject') ||
      !/^[a-zA-Z0-9-]{1,128}$/.test(reference) || !reason || reason.length > 500) {
    return finish('orders', data, 'invalid')
  }
  try {
    if (command === 'refund') await refundOrder(reference, reason)
    else await reviewRefund(reference, command, reason, Number(field(data, 'requestId')))
  } catch {
    reportTransactionFailure('refund_review', reference)
    return finish('orders', data, 'failed')
  }
  return finish('orders', data, 'saved')
}

export async function reconcileAction(data: FormData) {
  await requireRole('admin')
  const reference = field(data, 'id')
  if (field(data, 'command') !== 'reconcile' || !/^[a-zA-Z0-9-]{1,128}$/.test(reference)) {
    return finish('orders', data, 'invalid')
  }
  try {
    await reconcileOrder(reference)
  } catch {
    reportTransactionFailure('reconcile', reference)
    return finish('orders', data, 'failed')
  }
  return finish('orders', data, 'saved')
}
