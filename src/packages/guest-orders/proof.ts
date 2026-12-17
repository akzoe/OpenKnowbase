import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { database } from '@/packages/storage/server'
import { normalizePhone } from '@/packages/identity/addresses'
import type { Grant, Order } from '@/payload-types'

const prefix = 'okb-order-'
type Purpose = 'pay' | 'read'

function signature(reference: string, purpose: Purpose, expires: number) {
  const key = process.env.PAYLOAD_SECRET
  if (!key) throw new Error('Missing order proof signing key')
  return createHmac('sha256', key)
    .update(`openknowbase:order:v1:${reference}:${purpose}:${expires}`)
    .digest()
}

// Only the checkout and payment server functions issue these capabilities.
// No phone number or account ID is placed in the cookie or the return URL.
export async function issueOrderProof(reference: string, purpose: Purpose) {
  const maxAge = purpose === 'pay' ? 3600 : 400 * 86400
  const expires = Date.now() + maxAge * 1000
  const mac = signature(reference, purpose, expires).toString('base64url')
  const jar = await cookies()
  jar.set(prefix + reference, `${purpose}.${expires}.${mac}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.OKB_LOCAL !== '1' || process.env.OKB_SITE_URL?.startsWith('https://') === true,
    maxAge,
    path: '/',
  })
}

function validProof(reference: string, value: string): Purpose | null {
  if (!/^[0-9a-f]{32}$/.test(reference)) return null
  const match = /^(pay|read)\.(\d{13})\.([\w-]{43})$/.exec(value)
  if (!match || Number(match[2]) <= Date.now()) return null
  const purpose = match[1] as Purpose
  const expected = signature(reference, purpose, Number(match[2]))
  const actual = Buffer.from(match[3], 'base64url')
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? purpose : null
}

// This is strictly an order lookup. The result must never establish a user session.
export async function guestOrderBuyer(reference: string, paymentOnly: boolean) {
  const value = (await cookies()).get(prefix + reference)?.value
  const purpose = value && validProof(reference, value)
  if (!purpose || (paymentOnly && purpose !== 'pay')) return null
  const db = await database()
  const order = await db.prepare(`SELECT o.buyer_id AS buyerId FROM orders o
    JOIN users u ON u.id = o.buyer_id AND u.disabled = 0
    WHERE o.reference = ? AND o.provider = 'sandbox'`)
    .bind(reference).first<{ buyerId: number }>()
  return order?.buyerId ?? null
}

async function provenReferences(readOnly: boolean) {
  const jar = await cookies()
  return jar.getAll().flatMap(({ name, value }) => {
    if (!name.startsWith(prefix)) return []
    const reference = name.slice(prefix.length)
    const purpose = validProof(reference, value)
    return purpose && (!readOnly || purpose === 'read') ? [reference] : []
  })
}

type ProvenOrder = Pick<Order, 'reference' | 'title' | 'termDays' | 'amount' | 'status' | 'createdAt'>

// A phone filters a browser's signed receipts. It cannot establish ownership of
// any other purchase, even for the same recipient or the same knowledge base.
export async function provenOrders(input: string): Promise<ProvenOrder[]> {
  const phone = normalizePhone(input)
  if (!phone) return []
  const references = await provenReferences(false)
  if (!references.length) return []
  const db = await database()
  const orders = await db.prepare(`SELECT o.reference, o.title, o.term_days AS termDays,
      o.amount, o.status, o.created_at AS createdAt FROM orders o
    JOIN users u ON u.id = o.buyer_id AND u.disabled = 0 AND u.phone = ?
    WHERE o.reference IN (SELECT value FROM json_each(?)) AND o.provider = 'sandbox'
      AND o.status IN ('pending', 'paid')
    ORDER BY o.created_at DESC, o.id DESC`)
    .bind(phone, JSON.stringify(references)).all<ProvenOrder>()
  return orders.results
}

export async function guestGrant(baseId: number): Promise<Grant | null> {
  const references = await provenReferences(true)
  if (!references.length) return null

  // Walk backwards only through adjacent paid periods for this buyer and base.
  // A gap or a refunded predecessor breaks early access to a queued renewal.
  const db = await database()
  const now = new Date().toISOString()
  return db.prepare(`WITH RECURSIVE proven AS (
      SELECT reference, buyer_id FROM orders WHERE reference IN (SELECT value FROM json_each(?))
    ), valid AS (
      SELECT g.*, o.reference FROM grants g
      JOIN orders o ON o.id = g.order_id AND o.buyer_id = g.buyer_id AND o.base_id = g.base_id
      JOIN users u ON u.id = g.buyer_id AND u.disabled = 0
      JOIN knowledge_bases b ON b.id = g.base_id AND b.restricted = 0 AND b.effective_version_id IS NOT NULL
      WHERE g.buyer_id IN (SELECT buyer_id FROM proven) AND g.base_id = ?
        AND g.revoked_at IS NULL AND g.ends_at > ? AND g.starts_at < g.ends_at
        AND o.status = 'paid' AND o.paid_at IS NOT NULL AND o.provider = 'sandbox'
    ), periods AS (
      SELECT * FROM valid WHERE reference IN (SELECT reference FROM proven)
      UNION
      SELECT v.* FROM valid v JOIN periods p ON v.buyer_id = p.buyer_id AND v.ends_at = p.starts_at
    ) SELECT id, buyer_id AS buyer, base_id AS base, order_id AS "order", starts_at AS startsAt,
      ends_at AS endsAt, revoked_at AS revokedAt, created_at AS createdAt, updated_at AS updatedAt
      FROM periods WHERE starts_at <= ? LIMIT 1`)
    .bind(JSON.stringify(references), baseId, now, now).first<Grant>()
}
