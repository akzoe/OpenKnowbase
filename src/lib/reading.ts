import 'server-only'

import { cache } from 'react'
import { viewer } from '@/lib/auth'
import { activeGrant, getCreator, listNotes, relationId } from '@/lib/catalog'
import { cms } from '@/lib/cms'
import { guestGrant } from '@/lib/order-proof'

export function parseNoteId(value: string) {
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null
}

// Request-local only. Neither the working draft nor the body is needed to decide access.
const noteContext = cache(async (id: number) => {
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const payload = await cms()
  const note = await payload.findByID({
    collection: 'notes', id, depth: 0, disableErrors: true,
    select: {
      base: true, title: true, summary: true, audience: true, status: true,
      restricted: true, publishedAt: true, withdrawnAt: true, updatedAt: true,
    },
  })
  if (!note) return null
  const base = await payload.findByID({
    collection: 'knowledge-bases', id: relationId(note.base), depth: 0, disableErrors: true,
    select: {
      title: true, creator: true, saleStatus: true, saleBlocked: true, restricted: true,
      effectiveVersion: true, price30: true, price365: true,
    },
  })
  if (!base) return null
  const onSale = base.saleStatus === 'active' && !base.saleBlocked &&
    Boolean(await getCreator(relationId(base.creator)))
  return { note, base, onSale, title: note.title?.trim() || '未命名笔记' }
})

// Metadata never depends on who requested the page, including its creator.
export async function noteMetadata(id: number) {
  const context = await noteContext(id)
  if (!context) return null
  const { note, base, title, onSale } = context
  if (note.status !== 'published' || !base.effectiveVersion || base.restricted || note.restricted) {
    return null
  }
  const indexable = onSale && note.audience === 'public'
  return { title, indexable, description: indexable ? note.summary : null }
}

export async function noteAccess(id: number) {
  const context = await noteContext(id)
  if (!context) return null
  const { base, note } = context
  const user = await viewer()
  const readerId = user && !user.disabled ? user.id : null
  const isOwner = Boolean(readerId && user?.role === 'creator' && relationId(base.creator) === readerId)
  if (!isOwner && (!base.effectiveVersion || note.status === 'draft')) return null
  const facts = { ...context, isOwner, readerId }
  if (base.restricted || note.restricted) {
    return { ...facts, kind: 'temporarily_restricted' as const }
  }
  if (isOwner || (note.status === 'published' && note.audience === 'public')) {
    return { ...facts, kind: 'full' as const }
  }

  const grant = readerId ? await activeGrant(readerId, base.id) : user ? null : await guestGrant(base.id)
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

async function navigationFor(baseId: number, id: number) {
  const notes = await listNotes(baseId)
  const index = notes.findIndex((entry) => entry.id === id)
  if (index < 0) return null
  return {
    previousNoteId: notes[index - 1]?.id ?? null,
    previousTitle: notes[index - 1]?.title ?? null,
    nextNoteId: notes[index + 1]?.id ?? null,
    nextTitle: notes[index + 1]?.title ?? null,
  }
}

// The only note projection used by the page and the public read endpoint.
export async function readNote(id: number) {
  const access = await noteAccess(id)
  if (!access) return null
  const { base, note, title, kind, isOwner, onSale } = access
  if (kind === 'temporarily_restricted') return { id, kb_id: base.id, deliveryKind: kind }

  const navigation = note.status === 'published' ? await navigationFor(base.id, id) : null
  const preview = {
    id, kb_id: base.id, kb: { id: base.id, title: base.title },
    title, excerpt: note.summary, navigation,
  }
  if (kind === 'locked_preview') {
    const offers = onSale ? [
      { termDays: 30, amount: base.price30 },
      { termDays: 365, amount: base.price365 },
    ].filter(({ amount }) => amount > 0) : []
    return { ...preview, deliveryKind: kind, offers }
  }

  const payload = await cms()
  const content = await payload.findByID({
    collection: 'notes', id, depth: 0, disableErrors: true,
    select: { body: true, updatedAt: true },
  })
  // A concurrent revision must go through the access decision again.
  if (!content || content.updatedAt !== note.updatedAt) return null
  return {
    ...preview, deliveryKind: kind, isOwner,
    content: content.body, accessLevel: note.audience, status: note.status, updated_at: note.updatedAt,
  }
}
