import 'server-only'
import { guestGrant } from '@/packages/guest-orders/proof'
import type { viewer } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'
import type { Grant } from '@/payload-types'

export async function activeGrant(userId: number, baseId: number): Promise<Grant | null> {
  const db = await database()
  const now = new Date().toISOString()
  // Check the payment and account in the same snapshot as the grant. Sale state is independent.
  return db.prepare(`
    SELECT g.id, g.buyer_id AS buyer, g.base_id AS base, g.order_id AS "order",
      g.starts_at AS startsAt, g.ends_at AS endsAt, g.revoked_at AS revokedAt,
      g.created_at AS createdAt, g.updated_at AS updatedAt
    FROM grants g
    JOIN orders o ON o.id = g.order_id AND o.buyer_id = g.buyer_id AND o.base_id = g.base_id
    JOIN users u ON u.id = g.buyer_id AND u.disabled = 0
    WHERE g.buyer_id = ? AND g.base_id = ? AND o.status = 'paid' AND o.paid_at IS NOT NULL
      AND g.starts_at <= ? AND g.ends_at > ? AND (g.revoked_at IS NULL OR g.revoked_at > ?)
    LIMIT 1
  `).bind(userId, baseId, now, now, now).first<Grant>()
}

export function readerGrant(user: Awaited<ReturnType<typeof viewer>>, base: number) {
  if (!user) return guestGrant(base)
  return user.disabled ? null : activeGrant(user.id, base)
}
