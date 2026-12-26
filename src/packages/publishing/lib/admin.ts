import { directoryOrder } from '@/packages/directory/order'
import { snapshot, approvedPrice } from '@/packages/publishing/lib/transitions'
import { product, note } from '../draft'
import 'server-only'
import { z } from 'zod'
import { database } from '@/packages/storage/server'
import type { NoteDraft, ProductDraft } from '@/packages/publishing/author'

const positive = z.int().positive()
const position = z.int().nonnegative()
const text = (limit: number) => z.string().trim().min(1).max(limit)
const updatedAt = z.iso.datetime()
const settings = product.extend({
  cover: z
    .string()
    .regex(/^\/covers\/[a-z0-9_-]+\.(svg|png|webp|jpe?g)$/i)
    .max(140)
    .nullable(),
})
export const newBase = settings.extend({ creatorId: positive })
export const updateBase = settings.extend({ updatedAt, submit: z.boolean() })
export const changeSale = z.strictObject({ updatedAt, version: positive, status: z.enum(['active', 'stopped']) })
export const remove = z.strictObject({ updatedAt, confirm: z.literal(true), reason: text(500) })
export const restore = z.strictObject({ updatedAt })
export const sectionFields = z.strictObject({ title: text(80), position })
export const noteFields = note.extend({ sectionId: positive.nullable() })
export const editSection = sectionFields.extend({ updatedAt })
export const editNote = noteFields.extend({ updatedAt })

type Base = ProductDraft & {
  id: number
  creatorId: number
  author: string
  cover: string | null
  draft: string | null
  updatedAt: string
  archivedAt: string | null
  saleStatus: 'active' | 'stopped'
  version: number | null
  pending: number | null
  restricted: number
  saleBlocked: number
}
type Section = { id: number; title: string; position: number; updatedAt: string; count: number }
type Item = Pick<NoteDraft, 'title' | 'position' | 'audience'> & {
  id: number
  sectionId: number | null
  status: 'draft' | 'published' | 'withdrawn'
  updatedAt: string
  restricted: number
}

export async function adminBase(id: number) {
  const db = await database()
  const row = await db
    .prepare(
      `SELECT b.id, b.creator_id AS creatorId, COALESCE(u.display_name,u.username,'') AS author,
      b.title,b.description,b.category,b.price30,b.price365,b.cover,b.draft,b.updated_at AS updatedAt,
      b.archived_at AS archivedAt,b.sale_status AS saleStatus,b.sale_blocked AS saleBlocked,b.restricted,
      b.effective_version_id AS version,
      (SELECT id FROM product_versions WHERE base_id=b.id AND status='pending') AS pending
    FROM knowledge_bases b JOIN users u ON u.id=b.creator_id WHERE b.id=?`,
    )
    .bind(id)
    .first<Base>()
  if (!row) return null
  const { draft, ...base } = row
  return { ...base, draft: draft ? (JSON.parse(draft) as ProductDraft) : null }
}

export async function adminSections(base: number, id?: number) {
  const db = await database()
  return (
    await db
      .prepare(
        `SELECT s.id,s.title,s.position,s.updated_at AS updatedAt,
      (SELECT COUNT(*) FROM notes WHERE section_id=s.id AND status<>'withdrawn') AS count
    FROM kb_sections s WHERE s.base_id=? ${id === undefined ? '' : 'AND s.id=?'} ORDER BY s.position,s.id`,
      )
      .bind(...(id === undefined ? [base] : [base, id]))
      .all<Section>()
  ).results
}

export async function adminSectionOptions(base: number) {
  const db = await database()
  const rows = await db
    .prepare('SELECT id,title FROM kb_sections WHERE base_id=? ORDER BY position,id')
    .bind(base)
    .all<Pick<Section, 'id' | 'title'>>()
  return rows.results
}

export async function adminNotes(base: number) {
  const db = await database()
  return (
    await db
      .prepare(
        `SELECT n.id,n.title,n.position,n.section_id AS sectionId,n.status,n.audience,
      n.updated_at AS updatedAt,n.restricted FROM notes n
    LEFT JOIN kb_sections s ON s.id=n.section_id AND s.base_id=n.base_id
    WHERE n.base_id=? AND n.status<>'withdrawn'
    ORDER BY ${directoryOrder}`,
      )
      .bind(base)
      .all<Item>()
  ).results
}

export async function adminNote(base: number, id: number) {
  const db = await database()
  const note = await db
    .prepare(
      `SELECT id,title,summary,body,position,section_id AS sectionId,status,audience,
    updated_at AS updatedAt,restricted,draft FROM notes WHERE base_id=? AND id=? AND status<>'withdrawn'`,
    )
    .bind(base, id)
    .first<Item & NoteDraft & { draft: string | null }>()
  return note && { ...note, draft: note.draft ? (JSON.parse(note.draft) as NoteDraft) : null }
}

const actor = "EXISTS (SELECT 1 FROM users WHERE id=? AND role='admin' AND disabled=0)"
const writable = `${actor} AND EXISTS (SELECT 1 FROM knowledge_bases
  WHERE id=? AND archived_at IS NULL AND restricted=0)`
const noReview =
  "NOT EXISTS (SELECT 1 FROM product_versions WHERE base_id=knowledge_bases.id AND status='pending')"
function stamp(previous?: string) {
  return new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString()
}

// The audit statement immediately follows the guarded mutation on the same D1 connection.
async function mutate(
  db: D1Database,
  user: number,
  target: 'knowledge-base' | 'section' | 'note',
  id: number | null,
  action: string,
  write: D1PreparedStatement,
  reason?: string,
  extra: D1PreparedStatement[] = [],
) {
  const audit = db
    .prepare(
      `INSERT INTO audit_events(actor_id,action,target,reason)
    SELECT ?, ?, ? || COALESCE(?,last_insert_rowid()), ? WHERE changes()=1`,
    )
    .bind(user, `admin.${target}.${action}`, target + ':', id, reason ?? null)
  const [result] = await db.batch<{ id: number }>([write, audit, ...extra])
  return result.results[0] ?? null
}

export async function createAdminBase(user: number, data: z.infer<typeof newBase>) {
  const db = await database()
  const { creatorId, cover, ...draft } = data
  const write = db
    .prepare(
      `INSERT INTO knowledge_bases(creator_id,title,description,category,price30,price365,cover,draft)
    SELECT id,?,?,?,?,?,?,? FROM users WHERE id=? AND role='creator' AND disabled=0 AND ${actor} RETURNING id`,
    )
    .bind(
      draft.title,
      draft.description,
      draft.category,
      draft.price30,
      draft.price365,
      cover,
      JSON.stringify(draft),
      creatorId,
      user,
    )
  return mutate(db, user, 'knowledge-base', null, 'create', write)
}

export async function editAdminBase(user: number, id: number, data: z.infer<typeof updateBase>) {
  const db = await database()
  const { updatedAt, cover, submit, ...draft } = data
  const { title, description, category, price30, price365 } = draft
  if (submit && !price30 && !price365) return null
  const fields = [title, description, category, price30, price365]
  const changed = '(title,description,category,price30,price365) = (?,?,?,?,?)'
  const write = db
    .prepare(
      `UPDATE knowledge_bases SET draft=?,cover=?,updated_at=?,
      (title,description,category,price30,price365) =
      (SELECT CASE WHEN effective_version_id IS NULL THEN ? ELSE title END,
        CASE WHEN effective_version_id IS NULL THEN ? ELSE description END,
        CASE WHEN effective_version_id IS NULL THEN ? ELSE category END,
        CASE WHEN effective_version_id IS NULL THEN ? ELSE price30 END,
        CASE WHEN effective_version_id IS NULL THEN ? ELSE price365 END)
    WHERE id=? AND updated_at=? AND archived_at IS NULL AND restricted=0 AND ${actor} AND ${noReview}
      AND (?=0 OR NOT EXISTS (SELECT 1 FROM product_versions WHERE base_id=knowledge_bases.id
        AND (id=knowledge_bases.effective_version_id OR id=(SELECT MAX(id) FROM product_versions WHERE base_id=knowledge_bases.id))
        AND ${changed})) RETURNING id`,
    )
    .bind(
      JSON.stringify(draft),
      cover,
      stamp(updatedAt),
      ...fields,
      id,
      updatedAt,
      user,
      Number(submit),
      ...fields,
    )
  return mutate(
    db,
    user,
    'knowledge-base',
    id,
    submit ? 'submit' : 'update',
    write,
    undefined,
    submit ? [snapshot(db, id, draft)] : [],
  )
}

export async function adminSale(user: number, id: number, data: z.infer<typeof changeSale>) {
  const db = await database()
  const { status, updatedAt, version } = data
  const write = db
    .prepare(
      `UPDATE knowledge_bases SET sale_status=?,updated_at=?
    WHERE id=? AND updated_at=? AND effective_version_id=? AND sale_status<>? AND archived_at IS NULL AND ${actor}
      AND (?='stopped' OR (sale_blocked=0 AND restricted=0 AND EXISTS (
        SELECT 1 FROM product_versions v JOIN users u ON u.id=knowledge_bases.creator_id
        WHERE ${approvedPrice}
          AND u.disabled=0 AND u.role='creator'))) RETURNING id`,
    )
    .bind(status, stamp(updatedAt), id, updatedAt, version, status, user, status, version, id)
  return mutate(db, user, 'knowledge-base', id, status, write)
}

export async function archiveBase(
  user: number,
  id: number,
  data: z.infer<typeof remove> | z.infer<typeof restore>,
) {
  const db = await database()
  const now = stamp(data.updatedAt)
  const deleting = 'reason' in data
  const write = db
    .prepare(
      `UPDATE knowledge_bases SET sale_status='stopped',archived_at=?,updated_at=?
    WHERE id=? AND updated_at=? AND archived_at IS ${deleting ? '' : 'NOT'} NULL
      AND ${actor} AND ${noReview} RETURNING id`,
    )
    .bind(deleting ? now : null, now, id, data.updatedAt, user)
  return mutate(
    db,
    user,
    'knowledge-base',
    id,
    deleting ? 'archive' : 'restore',
    write,
    deleting ? data.reason : undefined,
  )
}

export async function saveSection(
  user: number,
  base: number,
  data: z.infer<typeof sectionFields>,
  current?: { id: number; updatedAt: string },
) {
  const db = await database()
  const args = [data.title, data.position, stamp(current?.updatedAt)]
  const write = current
    ? db
        .prepare(
          `UPDATE OR IGNORE kb_sections SET title=?,position=?,updated_at=? WHERE id=? AND base_id=?
        AND updated_at=? AND ${writable} RETURNING id`,
        )
        .bind(...args, current.id, base, current.updatedAt, user, base)
    : db
        .prepare(
          `INSERT OR IGNORE INTO kb_sections(title,position,updated_at,base_id)
        SELECT ?,?,?,? WHERE ${writable} RETURNING id`,
        )
        .bind(...args, base, user, base)
  return mutate(db, user, 'section', current?.id ?? null, current ? 'update' : 'create', write)
}

export async function deleteSection(user: number, base: number, id: number, data: z.infer<typeof remove>) {
  const db = await database()
  const write = db
    .prepare(
      `DELETE FROM kb_sections WHERE id=? AND base_id=? AND updated_at=? AND ${writable}
    AND NOT EXISTS (SELECT 1 FROM notes WHERE section_id=? AND status<>'withdrawn') RETURNING id`,
    )
    .bind(id, base, data.updatedAt, user, base, id)
  return mutate(db, user, 'section', id, 'delete', write, data.reason)
}

export async function saveAdminNote(
  user: number,
  base: number,
  data: z.infer<typeof noteFields>,
  current?: { id: number; updatedAt: string },
) {
  const db = await database()
  const now = stamp(current?.updatedAt)
  const section = '(? IS NULL OR EXISTS (SELECT 1 FROM kb_sections WHERE id=? AND base_id=?))'
  const values = [
    data.title,
    data.summary,
    data.body,
    data.position,
    data.sectionId,
    data.audience,
    data.publish ? 'published' : 'draft',
  ]
  const guard = [user, base, data.sectionId, data.sectionId, base]
  const write = current
    ? db
        .prepare(
          `UPDATE notes SET title=?,summary=?,body=?,position=?,section_id=?,audience=?,status=?,draft=NULL,
        published_at=COALESCE(published_at,?),updated_at=? WHERE id=? AND base_id=? AND updated_at=? AND restricted=0
        AND (status='draft' OR (status='published' AND audience=? AND ?=1))
        AND ${writable} AND ${section} RETURNING id`,
        )
        .bind(
          ...values,
          data.publish ? now : null,
          now,
          current.id,
          base,
          current.updatedAt,
          data.audience,
          Number(data.publish),
          ...guard,
        )
    : db
        .prepare(
          `INSERT INTO notes(title,summary,body,position,section_id,audience,status,base_id,published_at,updated_at)
        SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${writable} AND ${section} RETURNING id`,
        )
        .bind(...values, base, data.publish ? now : null, now, ...guard)
  return mutate(
    db,
    user,
    'note',
    current?.id ?? null,
    data.publish ? 'publish' : current ? 'update' : 'create',
    write,
  )
}

export async function deleteAdminNote(user: number, base: number, id: number, data: z.infer<typeof remove>) {
  const db = await database()
  const now = stamp(data.updatedAt)
  const write = db
    .prepare(
      `UPDATE notes SET status='withdrawn',withdrawn_at=?,updated_at=?,draft=NULL
    WHERE id=? AND base_id=? AND updated_at=? AND status IN ('draft','published') AND restricted=0
      AND ${writable} RETURNING id`,
    )
    .bind(now, now, id, base, data.updatedAt, user, base)
  return mutate(db, user, 'note', id, 'delete', write, data.reason)
}
