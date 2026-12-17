import { legalVersion } from '@/packages/legal/version'

export class OrderError extends Error {}

export function sandboxEnabled() {
  return (
    (!process.env.OKB_ENV || process.env.OKB_ENV === 'local') &&
    process.env.OKB_LOCAL === '1' &&
    process.env.OKB_SANDBOX === '1' &&
    !!process.versions?.node && !process.versions?.workerd &&
    globalThis.navigator?.userAgent !== 'Cloudflare-Workers'
  )
}

export type RefundStatus = 'requested' | 'processing' | 'rejected' | 'failed' | 'succeeded'

// The consent event binds the complete intent to its original server-side snapshot.
const orderFields = `'terms+privacy+payment', o.base_id, o.version_id, o.title, o.term_days, o.amount, o.provider`
export const intent = `json_array(${orderFields}, '${legalVersion.replaceAll("'", "''")}')`
export const acceptedIntent = `CASE WHEN json_valid(reason) THEN
  json_type(reason,'$[7]')='text' AND length(json_extract(reason,'$[7]'))>0
  AND json_remove(reason,'$[7]')=json_array(${orderFields}) END`

export const validOrder = (proof: string) => `o.amount>0 AND typeof(o.amount)='integer' AND o.term_days IN (30,365)
  AND EXISTS (SELECT 1 FROM audit_events WHERE actor_id=o.buyer_id
    AND action='order.create' AND target='orders:' || o.reference AND ${proof})`
