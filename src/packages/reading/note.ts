import { directoryOrder, adjacent } from '@/packages/directory/order'
import 'server-only'

import { cache } from 'react'
import { viewer } from '@/packages/identity/session'
import { readerGrant } from '@/packages/reading/catalog'
import { database } from '@/packages/storage/server'
import type { Note } from '@/payload-types'

export function parseNoteId(value: string) {
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null
}

type ReadingRow = Pick<Note, 'title' | 'summary' | 'audience' | 'status' | 'publishedAt' | 'withdrawnAt' | 'updatedAt'> & {
  restricted: number
  baseId: number
  baseTitle: string
  creator: number
  archivedAt: string | null
  baseRestricted: number
  effectiveVersion: number | null
  price30: number
  price365: number
  onSale: number | null
}

// Request-local only. Neither the working draft nor the body is needed to decide access.
const noteContext = cache(async (id: number) => {
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const db = await database()
  const row = await db.prepare(`
    SELECT n.title, n.summary, n.audience, n.status, n.restricted, n.published_at AS publishedAt,
      n.withdrawn_at AS withdrawnAt, n.updated_at AS updatedAt, b.id AS baseId, b.title AS baseTitle,
      b.archived_at AS archivedAt, b.creator_id AS creator, b.restricted AS baseRestricted, b.effective_version_id AS effectiveVersion,
      b.price30, b.price365, (b.sale_status = 'active' AND b.sale_blocked = 0 AND u.role = 'creator'
        AND u.disabled = 0 AND u.username <> '') AS onSale
    FROM notes n JOIN knowledge_bases b ON b.id = n.base_id
    LEFT JOIN users u ON u.id = b.creator_id
    WHERE n.id = ?
  `).bind(id).first<ReadingRow>()
  if (!row) return null
  const { baseId, baseTitle, creator, archivedAt, baseRestricted, effectiveVersion, price30, price365, onSale, ...note } = row
  const base = { id: baseId, title: baseTitle, creator, archivedAt, restricted: !!baseRestricted, effectiveVersion, price30, price365 }
  return { note, base, onSale: !!onSale, title: note.title?.trim() || 'Untitled note' }
})

// Metadata never depends on who requested the page, including its creator.
export async function noteMetadata(id: number) {
  const context = await noteContext(id)
  if (!context) return null
  const { note, base, title, onSale } = context
  if (base.archivedAt || note.status !== 'published' || !base.effectiveVersion || base.restricted || note.restricted) {
    return null
  }
  const indexable = onSale && note.audience === 'public'
  return { title, indexable, description: indexable ? note.summary : null }
}

async function noteAccess(id: number) {
  const context = await noteContext(id)
  if (!context) return null
  const { base, note } = context
  const user = await viewer()
  const readerId = user && !user.disabled ? user.id : null
  const isOwner = Boolean(readerId && user?.role === 'creator' && base.creator === readerId)
  if (!isOwner && (!base.effectiveVersion || note.status === 'draft')) return null
  const facts = { ...context, isOwner, readerId }
  if (base.restricted || note.restricted) {
    return { ...facts, kind: 'temporarily_restricted' as const }
  }
  if (!base.archivedAt && (isOwner || (note.status === 'published' && note.audience === 'public'))) {
    return { ...facts, kind: 'full' as const }
  }

  const grant = await readerGrant(user, base.id)
  if (base.archivedAt && (!grant || note.status === 'draft')) return null
  if (note.status === 'withdrawn') {
    // Withdrawal preserves delivery only under a grant that already covered this note.
    if (!grant || !note.publishedAt || !note.withdrawnAt) return null
    const withdrawn = Date.parse(note.withdrawnAt)
    if (!(Date.parse(note.publishedAt) < withdrawn && Date.parse(grant.startsAt) < withdrawn)) {
      return null
    }
  }
  if (grant) return { ...facts, kind: 'full' as const }
  return { ...facts, kind: 'locked_preview' as const }
}

type Navigation = {
  previousNoteId: number | null
  previousTitle: string | null
  nextNoteId: number | null
  nextTitle: string | null
}

function neighbor(direction: 'previous' | 'next') {
  return `SELECT n.id FROM notes n LEFT JOIN kb_sections s ON s.id=n.section_id
    WHERE n.base_id=current.base_id AND n.status='published' AND n.restricted=0
      AND ${adjacent(direction)}`
}

async function deliveryFor(id: number, baseId: number, updatedAt: string, archivedAt: string | null, kind: 'full' | 'locked_preview') {
  const db = await database()
  const row = await db.prepare(`
    SELECT ${kind === 'full' ? 'current.body' : 'NULL'} AS content,
           current.status = 'published' AND b.effective_version_id IS NOT NULL AS listed,
           prev.id AS previousNoteId, prev.title AS previousTitle,
           nxt.id AS nextNoteId, nxt.title AS nextTitle
    FROM notes current
    JOIN knowledge_bases b ON b.id = current.base_id
    LEFT JOIN kb_sections cs ON cs.id=current.section_id
    LEFT JOIN notes prev ON prev.id = (${neighbor('previous')})
    LEFT JOIN notes nxt ON nxt.id = (${neighbor('next')})
    WHERE current.id = ? AND current.base_id = ? AND current.updated_at = ?
      AND current.restricted = 0 AND b.restricted = 0 AND b.archived_at IS ?
  `).bind(id, baseId, updatedAt, archivedAt).first<Navigation & { content: string | null; listed: number }>()
  if (!row) return null
  const { content, listed, ...navigation } = row
  return { content, navigation: listed ? navigation : null }
}

export async function publicNoteOffer(baseId: number) {
  const user = await viewer()
  const grant = await readerGrant(user, baseId)
  if (grant) return null

  const db = await database()
  const row = await db.prepare(`
    SELECT n.id, n.title, v.price30, v.price365
    FROM knowledge_bases b
    JOIN product_versions v ON v.id = b.effective_version_id AND v.base_id = b.id
    JOIN users u ON u.id = b.creator_id AND u.disabled = 0 AND u.role = 'creator' AND u.username <> ''
    JOIN notes n ON n.base_id = b.id
    LEFT JOIN kb_sections s ON s.id=n.section_id
    WHERE b.id = ? AND b.creator_id <> ? AND b.restricted = 0 AND b.sale_status = 'active'
      AND b.sale_blocked = 0 AND v.status = 'approved'
      AND n.status = 'published' AND n.restricted = 0 AND n.audience = 'members'
    ORDER BY ${directoryOrder} LIMIT 1
  `).bind(baseId, user?.id ?? -1).first<{ id: number; title: string; price30: number; price365: number }>()
  if (!row) return null
  const offers = [
    { termDays: 30, amount: row.price30 },
    { termDays: 365, amount: row.price365 },
  ].filter(({ amount }) => Number.isSafeInteger(amount) && amount > 0)
  return offers.length ? { offers, id: row.id, title: row.title } : null
}

// The only note projection used by the page and the public read endpoint.
export async function readNote(id: number) {
  const access = await noteAccess(id)
  if (!access) return null
  const { base, note, title, kind, isOwner, onSale } = access
  if (kind === 'temporarily_restricted') return { id, kb_id: base.id, deliveryKind: kind }

  // A concurrent revision must go through the access decision again.
  const delivery = await deliveryFor(id, base.id, note.updatedAt, base.archivedAt, kind)
  if (!delivery) return null
  const preview = {
    id, kb_id: base.id, kb: { id: base.id, title: base.title },
    title, excerpt: note.summary, navigation: delivery.navigation,
  }
  if (kind === 'locked_preview') {
    const offers = onSale ? [
      { termDays: 30, amount: base.price30 },
      { termDays: 365, amount: base.price365 },
    ].filter(({ amount }) => amount > 0) : []
    return { ...preview, deliveryKind: kind, offers }
  }

  if (delivery.content === null) return null
  return {
    ...preview, deliveryKind: kind, isOwner,
    content: delivery.content, accessLevel: note.audience, status: note.status, updated_at: note.updatedAt,
  }
}

export async function reportableNote(id: number, reader: number) {
  const access = await noteAccess(id)
  if (!access || access.readerId !== reader || access.kind === 'temporarily_restricted' || access.note.status === 'draft') return null
  return { kind: 'note' as const, id, title: access.title, updatedAt: access.note.updatedAt }
}

export async function opening(id: number) {
  const access = await noteAccess(id)
  if (access?.kind !== 'full' || !access.readerId || access.isOwner) return null
  return { reader: access.readerId, base: access.base.id, audience: access.note.audience }
}
