'use server'

import { reportTransactionFailure } from '@/packages/telemetry/events'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireRole } from '@/packages/identity/session'
import { govern, isGovernanceCommand } from '@/packages/operations/governance'
import { refundOrder } from '@/packages/payments/orders'
import { reviewVersion } from '@/packages/publishing/author'
import { reconcileOrder, reviewRefund } from '@/packages/payments/process'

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

export async function governanceAction(data: FormData) {
  const actor = await requireRole('admin')
  const command = field(data, 'command')
  const section = command.startsWith('user.') || command.startsWith('creator.') ? 'users' : 'kbs'
  const reason = field(data, 'reason')
  const id = Number(field(data, 'id'))
  if (!isGovernanceCommand(command) || !Number.isSafeInteger(id) || id < 1 || !reason || reason.length > 500) {
    return finish(section, data, 'invalid')
  }
  let changed = false
  try {
    changed = await govern(actor.id, command, id, reason)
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
