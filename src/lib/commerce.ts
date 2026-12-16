import 'server-only'
import { legalVersion } from '@/app/(frontend)/legal/version'
import { requireRole, viewer } from '@/lib/auth'
import { database } from '@/lib/cms'
import { resolveGuestBuyer } from '@/lib/guest'
import { normalizePhone } from '@/lib/identity'
import { guestOrderBuyer, issueOrderProof } from '@/lib/order-proof'
import { airwallexEnabled, airwallexScope } from '@/lib/airwallex'
import type { Order } from '@/payload-types'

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

function assertSandbox() {
  if (!sandboxEnabled()) throw new OrderError('模拟支付未开放。')
}

// Both the offer shown to the reader and the write use the approved version.
// The projected price and the creator's editable draft never authorize a purchase.
const offerSource = `
  FROM knowledge_bases b
  JOIN product_versions v ON v.id = b.effective_version_id AND v.base_id = b.id
  JOIN users creator ON creator.id = b.creator_id AND creator.disabled = 0 AND creator.role = 'creator'
  WHERE b.id = ? AND v.status = 'approved' AND b.sale_status = 'active'
    AND b.restricted = 0 AND b.sale_blocked = 0 AND b.creator_id <> ?`

const hasTerms = 'EXISTS (SELECT 1 FROM creator_terms WHERE creator_id=b.creator_id)'

export async function checkoutOffer(baseId: number) {
  const buyer = await viewer()
  const db = await database()
  return db.prepare(`SELECT v.id AS versionId, v.title, v.price30, v.price365,
    ${airwallexEnabled() ? hasTerms : '1'} AS canSell,
    (SELECT MAX(ends_at) FROM grants WHERE buyer_id = ? AND base_id = b.id
       AND revoked_at IS NULL AND ends_at > ?) AS renewAt ${offerSource}`)
    .bind(buyer?.id ?? null, new Date().toISOString(), baseId, buyer?.id ?? -1)
    .first<{
      versionId: number
      title: string
      price30: number
      price365: number
      renewAt: string | null
      canSell: number
    }>()
}

type Checkout = {
  reference: string
  baseId: number
  versionId: number
  buyerId: number | null
  phone?: string | null
  termDays: number
  consent: boolean
}

// The consent event binds the complete intent to its original server-side snapshot.
const orderFields = `'terms+privacy+payment', o.base_id, o.version_id, o.title, o.term_days, o.amount, o.provider`
export const intent = `json_array(${orderFields}, '${legalVersion.replaceAll("'", "''")}')`
export const acceptedIntent = `CASE WHEN json_valid(reason) THEN
  json_type(reason,'$[7]')='text' AND length(json_extract(reason,'$[7]'))>0
  AND json_remove(reason,'$[7]')=json_array(${orderFields}) END`

export async function createOrder(input: Checkout) {
  const provider = airwallexEnabled() ? 'airwallex' : 'sandbox'
  if (provider === 'sandbox') assertSandbox()
  const user = await viewer()
  if (!user && provider === 'airwallex') throw new OrderError('请先登录再付款。')
  const { reference, baseId, versionId, termDays } = input
  if (
    (user?.id ?? null) !== input.buyerId || input.consent !== true ||
    !/^[0-9a-f]{32}$/.test(reference) || (termDays !== 30 && termDays !== 365)
  ) throw new OrderError('请重新选择期限并同意相关协议。')

  const phone = normalizePhone(input.phone)
  let buyerId = user?.id
  if (!buyerId) {
    if (!phone) throw new OrderError('请填写中国大陆手机号。')
    buyerId = await resolveGuestBuyer(phone)
  }
  const db = await database()
  const price = termDays === 30 ? 'v.price30' : 'v.price365'
  // A form has one server-generated reference. A retry must match all original fields.
  const [insert, , lookup] = await db.batch<{ reference: string }>([
    db.prepare(`INSERT INTO orders
        (reference, buyer_id, base_id, version_id, title, term_days, amount, status, provider)
      SELECT ?, ?, b.id, v.id, v.title, ?, ${price}, 'pending', ?
      ${offerSource} ${provider === 'airwallex' ? 'AND ' + hasTerms : ''} AND v.id = ? AND ${price} > 0 AND typeof(${price}) = 'integer'
        AND EXISTS (SELECT 1 FROM users WHERE id = ? AND disabled = 0
          AND (? = 1 OR (role = 'reader' AND phone = ?)))
      ON CONFLICT(reference) DO NOTHING`)
      .bind(reference, buyerId, termDays, provider, baseId, buyerId, versionId, buyerId, user ? 1 : 0, phone),
    db.prepare(`INSERT INTO audit_events (actor_id, action, target, reason)
      SELECT o.buyer_id, 'order.create', 'orders:' || o.reference, ${intent}
      FROM orders o WHERE o.reference = ? AND o.buyer_id = ? AND o.status = 'pending'
        AND o.base_id = ? AND o.version_id = ? AND o.term_days = ? AND o.provider = ?
        AND NOT EXISTS (SELECT 1 FROM audit_events WHERE target = 'orders:' || o.reference
          AND action = 'order.create')`)
      .bind(reference, buyerId, baseId, versionId, termDays, provider),
    db.prepare(`SELECT reference FROM orders WHERE reference = ? AND buyer_id = ?
      AND base_id = ? AND version_id = ? AND term_days = ? AND provider = ?`)
      .bind(reference, buyerId, baseId, versionId, termDays, provider),
    ...(provider === 'airwallex' ? [db.prepare(`INSERT INTO payment_ledger(reference,channel_scope)
      SELECT reference,? FROM orders WHERE reference=? AND buyer_id=? AND provider='airwallex' AND status='pending'
      ON CONFLICT(reference) DO NOTHING`).bind(airwallexScope(), reference, buyerId)] : []),
  ])
  if (!lookup.results.length) throw new OrderError('订阅选项已变更，请重新确认。')
  if (!user && insert.meta.changes) await issueOrderProof(reference, 'pay')
  return reference
}

export type Receipt = Pick<Order, 'reference' | 'title' | 'termDays' | 'amount' | 'status' | 'provider'> & {
  baseId: number
  startsAt: string | null
  endsAt: string | null
}

export async function buyerReceipt(reference: string) {
  if (!reference || reference.length > 128) return null
  const buyer = await viewer()
  const buyerId = buyer?.id ?? await guestOrderBuyer(reference, false)
  if (!buyerId) return null
  const db = await database()
  return db.prepare(`SELECT o.reference, o.title, o.base_id AS baseId, o.term_days AS termDays,
    o.amount, o.status, o.provider, g.starts_at AS startsAt, g.ends_at AS endsAt
    FROM orders o LEFT JOIN grants g ON g.order_id = o.id AND g.buyer_id = o.buyer_id
      AND g.base_id = o.base_id AND g.revoked_at IS NULL
    WHERE o.reference = ? AND o.buyer_id = ?`)
    .bind(reference, buyerId).first<Receipt>()
}

// Every statement in a transition uses the same order predicate. D1 executes the
// batch serially in one transaction. Change status last, so a competing action
// sees either the complete transition or no change at all.
function audit(db: D1Database, actor: number, action: string, eligible: string,
  args: (string | number)[], reason: string | null = null) {
  return db.prepare(`INSERT INTO audit_events (actor_id, action, target, reason)
    SELECT ?, ?, 'orders:' || o.reference, ? FROM orders o WHERE ${eligible}`)
    .bind(actor, action, reason, ...args)
}

const owned = `o.reference = ? AND o.buyer_id = ? AND o.provider = 'sandbox'
  AND EXISTS (SELECT 1 FROM users WHERE id = o.buyer_id AND disabled = 0)`

export async function confirmSandboxOrder(reference: string) {
  assertSandbox()
  const buyer = await viewer()
  const buyerId = buyer?.id ?? await guestOrderBuyer(reference, true)
  if (!buyerId) {
    // Successful guest confirmation replaces the short payment cookie. A retry
    // with a reading proof may observe its result but cannot extend that proof.
    const receipt = await buyerReceipt(reference)
    if (receipt?.provider === 'sandbox' && receipt.status === 'paid' && receipt.startsAt && receipt.endsAt) return
    throw new OrderError('订单当前无法支付。')
  }
  const db = await database()
  const args = [reference, buyerId]
  const now = new Date().toISOString()
  const eligible = `${owned} AND o.status = 'pending' AND o.paid_at IS NULL
    AND o.amount > 0 AND typeof(o.amount) = 'integer'
    AND EXISTS (SELECT 1 FROM audit_events WHERE actor_id = o.buyer_id
      AND action = 'order.create' AND target = 'orders:' || o.reference AND reason = ${intent})
    AND EXISTS (SELECT 1 FROM knowledge_bases b
      JOIN product_versions v ON v.id = b.effective_version_id AND v.base_id = b.id
      JOIN users creator ON creator.id = b.creator_id AND creator.disabled = 0 AND creator.role = 'creator'
      WHERE b.id = o.base_id AND b.creator_id <> o.buyer_id AND b.restricted = 0
        AND b.sale_blocked = 0 AND b.sale_status = 'active'
        AND v.id = o.version_id AND v.title = o.title AND v.status = 'approved'
        AND o.amount = CASE o.term_days WHEN 30 THEN v.price30 WHEN 365 THEN v.price365 END)`

  await issueGrant(db, eligible, args, now, buyerId, owned)
  if (!buyer) await issueOrderProof(reference, 'read')
}

export async function issueGrant(db: D1Database, eligible: string, args: (string | number)[],
  now: string, buyerId: number, owned: string, extra: D1PreparedStatement[] = []) {
  // Calculate the next period inside the write, including queued renewals. The
  // unique order_id constraint makes duplicate issuance roll back the entire batch.
  const batch = await db.batch([
    ...extra,
    audit(db, buyerId, 'order.confirm', eligible, args),
    db.prepare(`INSERT INTO grants (buyer_id, base_id, order_id, starts_at, ends_at)
      SELECT buyer_id, base_id, id, starts,
        strftime('%Y-%m-%dT%H:%M:%fZ', starts, '+' || term_days || ' days')
      FROM (SELECT o.*, MAX(?, COALESCE((SELECT MAX(g.ends_at) FROM grants g
        WHERE g.base_id = o.base_id AND g.buyer_id = o.buyer_id AND g.revoked_at IS NULL), '')) AS starts
        FROM orders o WHERE ${eligible})`)
      .bind(now, ...args),
    db.prepare(`UPDATE orders AS o SET status = 'paid', paid_at = ?, updated_at = ?
      WHERE ${eligible}`).bind(now, now, ...args),
    db.prepare(`SELECT o.id FROM orders o JOIN grants g ON g.order_id = o.id
      AND g.buyer_id = o.buyer_id AND g.base_id = o.base_id AND g.revoked_at IS NULL
      WHERE ${owned} AND o.status = 'paid' AND o.paid_at IS NOT NULL`).bind(...args),
  ])
  if (!batch.at(-1)?.results.length) throw new OrderError('订单当前无法支付。')
}

export async function cancelOrder(reference: string) {
  const buyer = await viewer()
  const buyerId = buyer?.id ?? await guestOrderBuyer(reference, true)
  if (!buyerId) throw new OrderError('订单当前无法取消。')
  const provider = (await buyerReceipt(reference))?.provider
  if (buyer && provider === 'airwallex') {
    const { cancelCheckout } = await import('@/lib/transactions')
    return cancelCheckout(reference)
  }
  if (provider !== 'sandbox') throw new OrderError('订单当前无法取消。')
  const db = await database()
  const args = [reference, buyerId]
  const eligible = `${owned} AND o.status = 'pending' AND o.paid_at IS NULL`
  const [, , final] = await db.batch([
    audit(db, buyerId, 'order.cancel', eligible, args),
    db.prepare(`UPDATE orders AS o SET status = 'cancelled', updated_at = ? WHERE ${eligible}`)
      .bind(new Date().toISOString(), ...args),
    db.prepare(`SELECT o.id FROM orders o WHERE ${owned} AND o.status = 'cancelled'`).bind(...args),
  ])
  if (!final.results.length) throw new OrderError('订单当前无法取消。')
}

export async function refundOrder(reference: string, reason: string) {
  assertSandbox()
  const admin = await requireRole('admin')
  const note = reason.trim()
  if (!note || note.length > 500) throw new OrderError('请填写 1 至 500 字的退款原因。')
  const db = await database()
  const now = new Date().toISOString()
  const args = [reference, admin.id]
  const eligible = `o.reference = ? AND o.provider = 'sandbox' AND o.status = 'paid'
    AND o.paid_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payment_ledger WHERE reference=o.reference)
    AND EXISTS (SELECT 1 FROM users WHERE id = ?
      AND role = 'admin' AND disabled = 0)
    AND EXISTS (SELECT 1 FROM grants g WHERE g.order_id = o.id AND g.buyer_id = o.buyer_id
      AND g.base_id = o.base_id)`
  const [, , changed] = await db.batch([
    audit(db, admin.id, 'order.refund', eligible, args, note),
    db.prepare(`UPDATE grants SET revoked_at = ?, updated_at = ? WHERE revoked_at IS NULL
      AND order_id IN (SELECT o.id FROM orders o WHERE ${eligible})`).bind(now, now, ...args),
    db.prepare(`UPDATE orders AS o SET status = 'refunded', updated_at = ? WHERE ${eligible}`)
      .bind(now, ...args),
  ])
  if (!changed.meta.changes) throw new OrderError('订单当前无法退款。')
}
