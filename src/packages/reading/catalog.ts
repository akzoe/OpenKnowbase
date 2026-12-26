import { compareNotes } from '@/packages/directory/order'
import 'server-only'

import { viewer } from '@/packages/identity/session'
import { guestGrant } from '@/packages/guest-orders/proof'
import { cache } from 'react'
import type { Where } from 'payload'
import { cms, database } from '@/packages/storage/server'
import type { Grant, KnowledgeBase, Note } from '@/payload-types'

export type NotePreview = Pick<Note, 'id' | 'title' | 'summary' | 'audience' | 'position' | 'publishedAt'> & {
  section: { id: number; title: string; position: number } | null
}

export function relationId(value: number | { id: number }) {
  return typeof value === 'number' ? value : value.id
}

const basePageSize = 100

function listedBaseQuery(page: number, creatorId?: number) {
  return {
    collection: 'knowledge-bases' as const,
    depth: 0,
    pagination: false,
    page,
    limit: basePageSize,
    where: {
      effectiveVersion: { exists: true },
      restricted: { equals: false },
      saleStatus: { equals: 'active' },
      saleBlocked: { equals: false },
      ...(creatorId === undefined ? {} : { creator: { equals: creatorId } }),
      'creator.disabled': { equals: false },
      'creator.role': { equals: 'creator' },
    },
    sort: ['-updatedAt', '-id'],
  }
}

export async function collectListedBases<T>(
  find: (query: ReturnType<typeof listedBaseQuery>) => Promise<{ docs: T[] }>,
  creatorId?: number,
) {
  const bases: T[] = []
  for (let page = 1; ; page++) {
    const { docs } = await find(listedBaseQuery(page, creatorId))
    bases.push(...docs)
    if (docs.length < basePageSize) return bases
  }
}

export async function listBases(creatorId?: number): Promise<KnowledgeBase[]> {
  const payload = await cms()
  return collectListedBases(query => payload.find({ ...query, select: { draft: false } }), creatorId)
}

// A sale stop removes the listing without invalidating the catalog or existing grants.
export const getBase = cache(async (id: number): Promise<KnowledgeBase | null> => {
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const payload = await cms()
  const base = await payload.findByID({
    collection: 'knowledge-bases', id, depth: 0, disableErrors: true, select: { draft: false },
  })
  if (!base?.effectiveVersion || base.restricted) return null
  if (base.archivedAt) {
    const user = await viewer()
    const grant = await readerGrant(user, id)
    if (!grant) return null
  }
  return base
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
    select: { title: true, summary: true, audience: true, position: true, sectionId: true, publishedAt: true },
    sort: ['position', 'id'],
  })
  const sections = new Map<number, NonNullable<NotePreview['section']>>()
  if (docs.some(note => note.sectionId)) {
    const db = await database()
    const rows = await db.prepare('SELECT id,title,position FROM kb_sections WHERE base_id=?')
      .bind(baseId).all<NonNullable<NotePreview['section']>>()
    for (const section of rows.results) sections.set(section.id, section)
  }
  return docs.map(({ id, title, summary, audience, position, publishedAt, sectionId }) => ({
    id, title, summary, audience, position, publishedAt, section: sections.get(sectionId ?? 0) ?? null,
  })).sort(compareNotes)
}

async function findCreator(where: Where) {
  const payload = await cms()
  const { docs: [user] } = await payload.find({
    collection: 'users',
    depth: 0,
    limit: 1,
    pagination: false,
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

export function readerGrant(user: Awaited<ReturnType<typeof viewer>>, base: number) {
  if (!user) return guestGrant(base)
  return user.disabled ? null : activeGrant(user.id, base)
}
