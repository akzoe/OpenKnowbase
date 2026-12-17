import 'server-only'
import { database } from '@/packages/storage/server'
import { OrderError } from './policy'
import { AirwallexError, airwallexScope } from '@/packages/airwallex'

export class ManualReview extends OrderError {}

export function paymentFailure(error: unknown) {
  if (error instanceof OrderError) return { manual: error instanceof ManualReview, detail: error.message }
  if (error instanceof AirwallexError && error.code !== 'unknown') {
    return { manual: true, detail: '渠道拒绝请求或返回异常，请人工核对原交易。' }
  }
  return { manual: false, detail: '渠道或存储异常，请核对原交易后重试。' }
}

const maxAttempts = 18
const exhausted = '自动核对次数已用完，请人工核对原单。'

type Claim = { reference: string; attempt: number; lease: number; refund: string | null }
export type Outcome = 'resolved' | 'deferred' | 'manual'

export async function processDue(check: (reference: string, refund: boolean) => Promise<Outcome>) {
  const db = await database()
  const now = Date.now()
  const claims = await db.prepare(`UPDATE payment_ledger SET retry_at=?,retry_count=retry_count+1
    WHERE reference IN (SELECT l.reference FROM payment_ledger l JOIN orders o ON o.reference=l.reference
      WHERE l.retry_at<=? AND o.provider='airwallex' AND l.channel_scope=? AND (
        (o.status='pending' AND l.started_at IS NOT NULL AND l.refund_status IS NULL) OR
        (o.status='paid' AND l.refund_status='processing')) ORDER BY l.retry_at,l.reference LIMIT 4)
    RETURNING reference,retry_count AS attempt,retry_at AS lease,refund_status AS refund`)
    .bind(now + 60_000, now, airwallexScope()).all<Claim>()
  const summary = { processed: claims.results.length, resolved: 0, deferred: 0, manual: 0 }
  await Promise.all(claims.results.map(async ({ reference, attempt, lease, refund }) => {
    let outcome: Outcome
    let detail: string | null = null
    try {
      if (attempt > maxAttempts) throw new ManualReview(exhausted)
      outcome = await check(reference, refund === 'processing')
    } catch (error) {
      const failure = paymentFailure(error)
      outcome = failure.manual || error instanceof OrderError ? 'manual' : 'deferred'
      detail = failure.detail
    }
    if (outcome === 'deferred' && attempt >= maxAttempts) {
      outcome = 'manual'
      detail = exhausted
    }
    const next = outcome === 'deferred' ? Date.now() + Math.min(120, 5 * 2 ** (attempt - 1)) * 60_000 : null
    const at = new Date().toISOString()
    await db.batch([
      db.prepare(`UPDATE payment_ledger SET retry_at=?,issue=COALESCE(?,issue),updated_at=?
        WHERE reference=? AND retry_at=? AND retry_count=? AND refund_status IS ?`)
        .bind(next, detail, at, reference, lease, attempt, refund),
      db.prepare(`INSERT INTO payment_events(reference,action,detail) VALUES (?,?,?)`)
        .bind(reference, `retry.${outcome}`, detail ?? `第 ${attempt} 次自动核对`),
    ])
    summary[outcome]++
  }))
  return summary
}
