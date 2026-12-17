'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { reconciliationPath as path, reviewDifference, runReconciliation } from '@/packages/reconciliation/report'

function field(data: FormData, key: string) {
  const value = data.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

export async function runAction(data: FormData) {
  const result = await runReconciliation(field(data, 'day'))
  if (result.error) redirect(`${path}?result=${result.error}`)
  revalidatePath(path)
  redirect(`${path}?run=${result.id}`)
}

export async function reviewAction(data: FormData) {
  const run = field(data, 'run').slice(0, 36)
  const item = Number(field(data, 'item'))
  const saved = await reviewDifference(run, item, field(data, 'note'))
  if (!saved) return 'failed' as const
  const query = new URLSearchParams({ run, result: 'saved' })
  if (field(data, 'pending') === '1') query.set('pending', '1')
  const page = field(data, 'page')
  if (/^[1-9]\d{0,5}$/.test(page)) query.set('page', page)
  revalidatePath(path)
  redirect(`${path}?${query}`)
}
