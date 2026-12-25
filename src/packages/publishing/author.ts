import { limits } from './draft'
import { snapshot, approvedPrice } from '@/packages/publishing/lib/transitions'
import { priceInFen } from './price'
import { legalVersion } from '@/packages/legal/version'
import { requireRole, requireUser } from '@/packages/identity/session'
import { cms, database } from '@/packages/storage/server'
import { isUsernameAvailableFormat } from '@/packages/identity/addresses'
import type { KnowledgeBase, Note, ProductVersion } from '@/payload-types'

export type ProductDraft = Pick<KnowledgeBase, 'title' | 'description' | 'category' | 'price30' | 'price365'>
export type NoteDraft = Pick<Note, 'title' | 'summary' | 'body' | 'position' | 'audience'>

export class CreatorError extends Error {}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new CreatorError(message)
}

// Preserve the timestamp from the rendered form through the conditional write.
// Changes in a different tab must not be overwritten by a stale submit.
function nextTimestamp(current: string, expected: string | null) {
  check(current === expected, 'This content changed elsewhere. Copy any unsaved changes, then refresh.')
  return new Date(Math.max(Date.now(), Date.parse(current) + 1)).toISOString()
}

export function relationID(value: number | { id: number }) {
  return typeof value === 'number' ? value : value.id
}

function text(value: string, name: string, limit: number) {
  check(typeof value === 'string' && value.trim(), `${name} is required.`)
  check(value.trim().length <= limit, `${name} must be at most ${limit} characters.`)
  return value.trim()
}

export function yuanToFen(input: string) {
  const result = priceInFen(input)
  check(result !== null, 'Enter a nonnegative price with up to two decimal places.')
  return result
}

function productFields(input: ProductDraft): ProductDraft {
  const { price30, price365 } = input
  check([price30, price365].every(p => Number.isSafeInteger(p) && p >= 0), 'Check the subscription price.')
  return {
    title: text(input.title, 'Name', limits.title),
    description: text(input.description, 'Description', limits.description),
    category: text(input.category, 'Category', limits.category),
    price30,
    price365,
  }
}

export function productDraft(base: KnowledgeBase) {
  return productFields((base.draft as ProductDraft) ?? base)
}

function noteFields(input: NoteDraft): NoteDraft {
  const { audience, position } = input
  check(audience === 'public' || audience === 'members', 'Select who can read this note.')
  check(Number.isSafeInteger(position) && position >= 0, 'Enter a nonnegative integer for display order.')
  return {
    title: text(input.title, 'Note title', limits.noteTitle),
    summary: text(input.summary, 'Summary', limits.summary),
    body: text(input.body, 'Note text', limits.body),
    audience,
    position,
  }
}

export function noteDraft(note: Note) {
  return noteFields((note.draft as NoteDraft) ?? note)
}

// Run immediately after a conditional write in the same D1 batch. A losing
// concurrent request must not produce an event for a transition it never made.
function transitionEvent(db: D1Database, actor: number, action: string, target: string, reason?: string) {
  return db.prepare(`INSERT INTO audit_events (actor_id, action, target, reason)
    SELECT ?, ?, ?, ? WHERE changes() = 1`).bind(actor, action, target, reason || null)
}

export async function requestCreator(displayName: string, username: string, bio: string, invitation: number) {
  const user = await requireUser('/creator-onboarding')
  check(user.role === 'reader' && !user.creatorRequested, 'This account doesn’t need another application.')
  const handle = user.username || username.trim().toLowerCase()
  check(isUsernameAvailableFormat(handle), 'Choose an available, non-reserved username with 2–30 letters, digits or underscores, including at least one non-digit.')
  const payload = await cms()
  const taken = await payload.count({
    collection: 'users',
    where: { username: { equals: handle }, id: { not_equals: user.id } },
  })
  check(!taken.totalDocs, 'Username taken. Choose another.')
  check(Number.isSafeInteger(invitation) && invitation > 0, 'You need a creator invitation first.')
  const db = await database()
  const [result] = await db.batch([
    db.prepare(`UPDATE users SET creator_requested=1,display_name=?,username=?,bio=?,updated_at=?
      WHERE id=? AND role='reader' AND disabled=0 AND creator_requested=0
        AND (username IS NULL OR username=?)
        AND (SELECT MAX(id) FROM creator_terms WHERE creator_id=users.id)=?`)
      .bind(text(displayName, 'Display name', 40), handle, text(bio, 'Creator bio', 300),
        new Date().toISOString(), user.id, handle, invitation),
    transitionEvent(db, user.id, 'creator.requested', `user:${user.id}`, `邀请 #${invitation} · 创作者协议 ${legalVersion}`),
  ])
  check(result.meta.changes === 1, 'The invitation changed or was already submitted. Refresh to check.')
}

export async function myBases() {
  const user = await requireRole('creator')
  const payload = await cms()
  return (await payload.find({
    collection: 'knowledge-bases', where: { creator: { equals: user.id }, archivedAt: { exists: false } },
    sort: '-updatedAt', depth: 0, pagination: false,
  })).docs
}

export async function ownedBase(id: number) {
  const user = await requireRole('creator')
  const payload = await cms()
  const result = await payload.find({
    collection: 'knowledge-bases', depth: 0, limit: 1,
    where: { id: { equals: id }, creator: { equals: user.id }, archivedAt: { exists: false } },
  })
  check(result.docs.length, 'Knowledge base not found or owned by another account.')
  return result.docs[0]
}

export async function createBase(input: ProductDraft) {
  const user = await requireRole('creator')
  const draft = productFields(input)
  const payload = await cms()
  return payload.create({
    collection: 'knowledge-bases', depth: 0,
    data: { ...draft, draft, creator: user.id, saleStatus: 'stopped', restricted: false, saleBlocked: false },
  })
}

export async function saveProduct(id: number, input: ProductDraft, submit: boolean, updatedAt: string) {
  const base = await ownedBase(id)
  check(!base.restricted, 'This knowledge base is restricted and can’t be edited.')
  const now = nextTimestamp(base.updatedAt, updatedAt)
  const draft = productFields(input)
  const payload = await cms()
  const [latest] = (await payload.find({
    collection: 'product-versions', where: { base: { equals: id } }, sort: '-id', depth: 0, limit: 1, pagination: false,
  })).docs
  check(latest?.status !== 'pending', 'A version is already under review. Wait for the result.')
  if (submit) {
    check(draft.price30 || draft.price365, 'Set a price above zero for at least one term.')
    const same = (version: ProductDraft) => JSON.stringify(draft) === JSON.stringify(productFields(version))
    check(!latest || !same(latest), 'Change the listing or price before submitting for review.')
    check(!base.effectiveVersion || !same(base), 'The draft matches the active version. No need to resubmit.')
  }

  const db = await database()
  const actor = relationID(base.creator)
  const save = db.prepare(`UPDATE knowledge_bases SET draft = ?, updated_at = ?
    WHERE id = ? AND creator_id = ? AND archived_at IS NULL AND restricted = 0 AND updated_at = ?
    AND NOT EXISTS (SELECT 1 FROM product_versions WHERE base_id = ? AND status = 'pending')`)
    .bind(JSON.stringify(draft), now, id, actor, updatedAt, id)
  // Save and snapshot the five reviewed fields together. A losing writer
  // creates neither a version nor a submission event.
  const [saved] = await db.batch([save, ...(submit ? [
    snapshot(db, id, draft),
    db.prepare(`INSERT INTO audit_events (actor_id, action, target)
      SELECT ?, 'product.submitted', 'product-version:' || id FROM product_versions
      WHERE base_id = ? AND status = 'pending' AND changes() = 1`).bind(actor, id),
  ] : [])])
  check(saved.meta.changes, 'This knowledge base has changed. Refresh and try again.')
}

export async function reviewVersion(
  id: number, decision: Extract<ProductVersion['status'], 'approved' | 'rejected'>, reason: string,
) {
  const admin = await requireRole('admin')
  check(decision === 'approved' || decision === 'rejected', '审核决定无效。')
  check(typeof reason === 'string', '请检查审核意见。')
  const comment = reason.trim()
  check(decision !== 'rejected' || comment, '退回时请填写原因。')
  const db = await database()
  const now = new Date().toISOString()
  // Project exactly the row consumed by this decision, in the same transaction.
  const [result] = await db.batch([
    db.prepare(`UPDATE product_versions SET status = ?, reason = ?, updated_at = ?
      WHERE id = ? AND status = 'pending'`).bind(decision, comment || null, now, id),
    ...(decision === 'approved' ? [db.prepare(`UPDATE knowledge_bases
        SET (title, description, category, price30, price365) =
          (SELECT title, description, category, price30, price365 FROM product_versions WHERE id = ?),
          effective_version_id = ?, sale_status = 'stopped', updated_at = ?
        WHERE changes() = 1 AND id = (SELECT base_id FROM product_versions WHERE id = ?)`)
      .bind(id, id, now, id)] : []),
    transitionEvent(db, admin.id, `product.${decision}`, `product-version:${id}`, comment),
  ])
  check(result.meta.changes, '此版本不存在或已完成审核。')
}

export async function setSale(id: number, version: number, status: KnowledgeBase['saleStatus']) {
  const base = await ownedBase(id)
  check(status === 'active' || status === 'stopped', 'Invalid sales status.')
  check(base.effectiveVersion && relationID(base.effectiveVersion) === version, 'Confirm the active version.')
  check(status !== 'active' || (!base.restricted && !base.saleBlocked), 'The platform has restricted sales.')
  const actor = relationID(base.creator)
  const db = await database()
  const [result] = await db.batch([
    db.prepare(`UPDATE knowledge_bases SET sale_status = ?, updated_at = ?
      WHERE id = ? AND creator_id = ? AND archived_at IS NULL AND sale_status <> ? AND effective_version_id = ?
      AND (? = 'stopped' OR (sale_blocked = 0 AND restricted = 0 AND EXISTS (
        SELECT 1 FROM product_versions v WHERE ${approvedPrice})))`)
      .bind(status, new Date().toISOString(), id, actor, status, version, status, version, id),
    transitionEvent(db, actor, `sale.${status}`, `knowledge-base:${id}`),
  ])
  check(result.meta.changes, 'Sales status or the active version changed. Refresh and try again.')
}

export async function ownedNote(id: number) {
  await requireRole('creator')
  const payload = await cms()
  const note = await payload.findByID({ collection: 'notes', id, depth: 0, disableErrors: true })
  check(note, 'Note not found.')
  const base = await ownedBase(relationID(note.base))
  return { note, base }
}

export async function saveNote(baseId: number, id: number | null, input: NoteDraft, publish: boolean, updatedAt: string | null) {
  const base = await ownedBase(baseId)
  check(!base.restricted, 'This knowledge base is restricted and can’t be edited.')
  const fields = noteFields(input)
  const actor = relationID(base.creator)
  if (id === null) {
    const db = await database()
    const now = new Date().toISOString()
    const insert = db.prepare(`INSERT INTO notes (base_id,title,summary,body,audience,position,status,published_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (
        SELECT 1 FROM knowledge_bases b JOIN users u ON u.id=b.creator_id
        WHERE b.id=? AND b.creator_id=? AND b.archived_at IS NULL AND b.restricted=0
          AND u.role='creator' AND u.disabled=0
      ) RETURNING id`).bind(baseId, fields.title, fields.summary, fields.body, fields.audience, fields.position,
        publish ? 'published' : 'draft', publish ? now : null, now, baseId, actor)
    const [created] = await db.batch<{ id: number }>([insert, ...(publish ? [
      db.prepare(`INSERT INTO audit_events (actor_id,action,target)
        SELECT ?, 'note.published', 'note:' || last_insert_rowid() WHERE changes()=1`).bind(actor),
    ] : [])])
    const createdId = created.results[0]?.id
    check(createdId, 'This knowledge base has changed. Refresh and try again.')
    return createdId
  }
  const payload = await cms()
  const note = await payload.findByID({ collection: 'notes', id, depth: 0, disableErrors: true })
  check(note && relationID(note.base) === baseId, 'This note belongs to another knowledge base.')
  check(!note.restricted && note.status !== 'withdrawn', 'Restricted or withdrawn notes can’t be edited.')
  const now = nextTimestamp(note.updatedAt, updatedAt)
  const live = note.status === 'published'
  check(!live || fields.audience === note.audience, 'Published notes can’t change visibility.')
  const db = await database()
  const condition = `WHERE id = ? AND base_id = ? AND restricted = 0 AND status = ? AND updated_at = ?
    AND EXISTS (SELECT 1 FROM knowledge_bases WHERE id = ? AND creator_id = ? AND archived_at IS NULL AND restricted = 0)`
  const args = [id, baseId, note.status, note.updatedAt, baseId, actor]
  const write = live && !publish
    ? db.prepare(`UPDATE notes SET draft = ?, updated_at = ? ${condition}`).bind(JSON.stringify(fields), now, ...args)
    : db.prepare(`UPDATE notes SET title = ?, summary = ?, body = ?, position = ?, audience = ?,
        status = ?, draft = NULL, published_at = ?, updated_at = ? ${condition}`)
      .bind(fields.title, fields.summary, fields.body, fields.position, fields.audience,
        publish ? 'published' : 'draft', note.publishedAt || (publish ? now : null), now, ...args)
  const [result] = await db.batch([write, ...(publish ? [transitionEvent(db, actor, 'note.published', `note:${id}`)] : [])])
  check(result.meta.changes, 'This note has changed. Refresh and try again.')
  return id
}

export async function withdrawNote(id: number, updatedAt: string) {
  const { base, note } = await ownedNote(id)
  check(!base.restricted && !note.restricted && note.status === 'published', 'Only unrestricted published notes can be withdrawn.')
  const actor = relationID(base.creator)
  const db = await database()
  const now = nextTimestamp(note.updatedAt, updatedAt)
  const [result] = await db.batch([
    db.prepare(`UPDATE notes SET status = 'withdrawn', withdrawn_at = ?, updated_at = ?
      WHERE id = ? AND base_id = ? AND status = 'published' AND restricted = 0 AND updated_at = ?
      AND EXISTS (SELECT 1 FROM knowledge_bases WHERE id = ? AND creator_id = ? AND archived_at IS NULL AND restricted = 0)`)
      .bind(now, now, id, base.id, updatedAt, base.id, actor),
    transitionEvent(db, actor, 'note.withdrawn', `note:${id}`),
  ])
  check(result.meta.changes, 'Note status changed. Refresh and try again.')
  return base.id
}
