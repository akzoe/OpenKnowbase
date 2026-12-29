import 'server-only'
import { cache } from 'react'
import { viewer } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'
import type { Note } from '@/payload-types'
import { readerGrant } from './grants'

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
export const noteContext = cache(async (id: number) => {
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

export async function noteAccess(id: number) {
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

export async function opening(id: number) {
  const access = await noteAccess(id)
  if (access?.kind !== 'full' || !access.readerId || access.isOwner) return null
  return { reader: access.readerId, base: access.base.id, audience: access.note.audience }
}
