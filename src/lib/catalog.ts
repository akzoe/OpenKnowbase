import 'server-only'

import { cache } from 'react'
import type { Where } from 'payload'
import { cms, database } from '@/lib/cms'
import type { Grant, KnowledgeBase, Note } from '@/payload-types'

export type NotePreview = Pick<Note, 'id' | 'title' | 'summary' | 'audience' | 'position' | 'publishedAt'>

export function relationId(value: number | { id: number }) {
  return typeof value === 'number' ? value : value.id
}

export async function listBases(): Promise<KnowledgeBase[]> {
  const payload = await cms()
  const { docs } = await payload.find({
    collection: 'knowledge-bases',
    depth: 0,
    pagination: false,
    select: { draft: false },
    where: {
      effectiveVersion: { exists: true },
      restricted: { equals: false },
      saleStatus: { equals: 'active' },
      saleBlocked: { equals: false },
      'creator.disabled': { equals: false },
      'creator.role': { equals: 'creator' },
    },
    sort: ['-updatedAt', '-id'],
  })
  return docs
}

// A sale stop removes the listing without invalidating the catalog or existing grants.
export const getBase = cache(async (id: number): Promise<KnowledgeBase | null> => {
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const payload = await cms()
  const base = await payload.findByID({
    collection: 'knowledge-bases', id, depth: 0, disableErrors: true, select: { draft: false },
  })
  return base?.effectiveVersion && !base.restricted ? base : null
})

export async function listNotes(baseId: number): Promise<NotePreview[]> {
  if (!(await getBase(baseId))) return []
  const payload = await cms()
  const { docs } = await payload.find({
    collection: 'notes',
    depth: 0,
    pagination: false,
    where: {
      base: { equals: baseId },
      status: { equals: 'published' },
      restricted: { equals: false },
    },
    select: { title: true, summary: true, audience: true, position: true, publishedAt: true },
    sort: ['position', 'id'],
  })
  return docs.map(({ id, title, summary, audience, position, publishedAt }) => ({
    id, title, summary, audience, position, publishedAt,
  }))
}

async function findCreator(where: Where) {
  const payload = await cms()
  const { docs: [user] } = await payload.find({
    collection: 'users',
    depth: 0,
    limit: 1,
    where: { ...where, role: { equals: 'creator' }, disabled: { equals: false } },
    select: { username: true, displayName: true, bio: true },
  })
  if (!user?.username) return null
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName?.trim() || user.username,
    bio: user.bio || '',
  }
}

export const getCreator = cache(async (id: number) => findCreator({ id: { equals: id } }))

export async function getCreatorByUsername(username: string) {
  return findCreator({ username: { equals: username } })
}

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
