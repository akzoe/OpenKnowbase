import { legalVersion } from '@/app/(frontend)/legal/version'
import { requireRole, requireUser } from '@/lib/auth'
import { cms, database } from '@/lib/cms'
import { isUsernameAvailableFormat } from '@/lib/identity'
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
  check(current === expected, '内容已在其他页面修改，请先复制未保存的内容，再刷新页面。')
  return new Date(Math.max(Date.now(), Date.parse(current) + 1)).toISOString()
}

export function relationID(value: number | { id: number }) {
  return typeof value === 'number' ? value : value.id
}

function text(value: string, name: string, limit: number) {
  check(typeof value === 'string' && value.trim(), `请填写${name}。`)
  check(value.trim().length <= limit, `${name}最多 ${limit} 字。`)
  return value.trim()
}

export function yuanToFen(input: string) {
  const amount = input.trim()
  check(/^\d+(\.\d{1,2})?$/.test(amount), '请输入非负价格，最多保留两位小数。')
  const [yuan, fen = ''] = amount.split('.')
  const result = Number(yuan + fen.padEnd(2, '0'))
  check(Number.isSafeInteger(result), '价格过高，请检查。')
  return result
}

function productFields(input: ProductDraft): ProductDraft {
  const { price30, price365 } = input
  check([price30, price365].every(p => Number.isSafeInteger(p) && p >= 0), '请检查订阅价格。')
  return {
    title: text(input.title, '名称', 120),
    description: text(input.description, '简介', 3000),
    category: text(input.category, '分类', 40),
    price30,
    price365,
  }
}

export function productDraft(base: KnowledgeBase) {
  return productFields((base.draft as ProductDraft) ?? base)
}

function noteFields(input: NoteDraft): NoteDraft {
  const { audience, position } = input
  check(audience === 'public' || audience === 'members', '请选择笔记可见性。')
  check(Number.isSafeInteger(position) && position >= 0, '排序请填写非负整数。')
  return {
    title: text(input.title, '笔记标题', 160),
    summary: text(input.summary, '摘要', 500),
    body: text(input.body, '正文', 100000),
    audience,
    position,
  }
}

export function noteDraft(note: Note) {
  return noteFields((note.draft as NoteDraft) ?? note)
}

async function audit(actor: number, action: string, target: string) {
  const payload = await cms()
  await payload.create({ collection: 'audit-events', data: { actor, action, target } })
}

// Run immediately after a conditional write in the same D1 batch. A losing
// concurrent request must not produce an event for a transition it never made.
function transitionEvent(db: D1Database, actor: number, action: string, target: string, reason?: string) {
  return db.prepare(`INSERT INTO audit_events (actor_id, action, target, reason)
    SELECT ?, ?, ?, ? WHERE changes() = 1`).bind(actor, action, target, reason || null)
}

export async function requestCreator(displayName: string, username: string, bio: string, invitation: number) {
  const user = await requireUser('/creator-onboarding')
  check(user.role === 'reader' && !user.creatorRequested, '当前账户无需重复提交申请。')
  const handle = user.username || username.trim().toLowerCase()
  check(isUsernameAvailableFormat(handle), '用户名不可用，请使用 2 至 30 位字母、数字或下划线，不能为纯数字或保留名称。')
  const payload = await cms()
  const taken = await payload.count({
    collection: 'users',
    where: { username: { equals: handle }, id: { not_equals: user.id } },
  })
  check(!taken.totalDocs, '用户名已被使用，请换一个。')
  check(Number.isSafeInteger(invitation) && invitation > 0, '请先取得创作者邀请。')
  const db = await database()
  const [result] = await db.batch([
    db.prepare(`UPDATE users SET creator_requested=1,display_name=?,username=?,bio=?,updated_at=?
      WHERE id=? AND role='reader' AND disabled=0 AND creator_requested=0
        AND (username IS NULL OR username=?)
        AND (SELECT MAX(id) FROM creator_terms WHERE creator_id=users.id)=?`)
      .bind(text(displayName, '展示名称', 40), handle, text(bio, '创作者简介', 300),
        new Date().toISOString(), user.id, handle, invitation),
    transitionEvent(db, user.id, 'creator.requested', `user:${user.id}`, `邀请 #${invitation} · 创作者协议 ${legalVersion}`),
  ])
  check(result.meta.changes === 1, '邀请已变更或已提交，请刷新后核对。')
}

export async function myBases() {
  const user = await requireRole('creator')
  const payload = await cms()
  return (await payload.find({
    collection: 'knowledge-bases', where: { creator: { equals: user.id } },
    sort: '-updatedAt', depth: 0, pagination: false,
  })).docs
}

export async function ownedBase(id: number) {
  const user = await requireRole('creator')
  const payload = await cms()
  const result = await payload.find({
    collection: 'knowledge-bases', depth: 0, limit: 1,
    where: { id: { equals: id }, creator: { equals: user.id } },
  })
  check(result.docs.length, '找不到此知识库，或它不属于当前账户。')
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
  check(!base.restricted, '知识库已被限制，暂时无法修改。')
  const now = nextTimestamp(base.updatedAt, updatedAt)
  const draft = productFields(input)
  const payload = await cms()
  const [latest] = (await payload.find({
    collection: 'product-versions', where: { base: { equals: id } }, sort: '-id', depth: 0, limit: 1,
  })).docs
  check(latest?.status !== 'pending', '已有待审核版本，请等待审核结果。')
  if (submit) {
    check(draft.price30 || draft.price365, '请至少为一种订阅时长设置大于零的价格。')
    const same = (version: ProductDraft) => JSON.stringify(draft) === JSON.stringify(productFields(version))
    check(!latest || !same(latest), '请修改商品内容或价格后再提交审核。')
    check(!base.effectiveVersion || !same(base), '草稿与生效版本相同，无需再次提交。')
  }

  const db = await database()
  const actor = relationID(base.creator)
  const save = db.prepare(`UPDATE knowledge_bases SET draft = ?, updated_at = ?
    WHERE id = ? AND creator_id = ? AND restricted = 0 AND updated_at = ?
    AND NOT EXISTS (SELECT 1 FROM product_versions WHERE base_id = ? AND status = 'pending')`)
    .bind(JSON.stringify(draft), now, id, actor, updatedAt, id)
  // Save and snapshot the five reviewed fields together. A losing writer
  // creates neither a version nor a submission event.
  const [saved] = await db.batch([save, ...(submit ? [
    db.prepare(`INSERT INTO product_versions (base_id, title, description, category, price30, price365, status)
      SELECT ?, ?, ?, ?, ?, ?, 'pending' WHERE changes() = 1`)
      .bind(id, draft.title, draft.description, draft.category, draft.price30, draft.price365),
    db.prepare(`INSERT INTO audit_events (actor_id, action, target)
      SELECT ?, 'product.submitted', 'product-version:' || id FROM product_versions
      WHERE base_id = ? AND status = 'pending' AND changes() = 1`).bind(actor, id),
  ] : [])])
  check(saved.meta.changes, '知识库已发生变化，请刷新页面后重试。')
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
  check(status === 'active' || status === 'stopped', '销售状态无效。')
  check(base.effectiveVersion && relationID(base.effectiveVersion) === version, '请确认当前生效版本。')
  check(status !== 'active' || (!base.restricted && !base.saleBlocked), '平台已限制销售。')
  const actor = relationID(base.creator)
  const db = await database()
  const [result] = await db.batch([
    db.prepare(`UPDATE knowledge_bases SET sale_status = ?, updated_at = ?
      WHERE id = ? AND creator_id = ? AND sale_status <> ? AND effective_version_id = ?
      AND (? = 'stopped' OR (sale_blocked = 0 AND restricted = 0 AND EXISTS (
        SELECT 1 FROM product_versions WHERE id = ? AND base_id = ? AND status = 'approved'
          AND (price30 > 0 OR price365 > 0))))`)
      .bind(status, new Date().toISOString(), id, actor, status, version, status, version, id),
    transitionEvent(db, actor, `sale.${status}`, `knowledge-base:${id}`),
  ])
  check(result.meta.changes, '销售状态或生效版本已变更，请刷新后重试。')
}

export async function ownedNote(id: number) {
  await requireRole('creator')
  const payload = await cms()
  const note = await payload.findByID({ collection: 'notes', id, depth: 0, disableErrors: true })
  check(note, '找不到此笔记。')
  const base = await ownedBase(relationID(note.base))
  return { note, base }
}

export async function saveNote(baseId: number, id: number | null, input: NoteDraft, publish: boolean, updatedAt: string | null) {
  const base = await ownedBase(baseId)
  check(!base.restricted, '知识库已被限制，暂时无法编辑。')
  const fields = noteFields(input)
  const payload = await cms()
  const actor = relationID(base.creator)
  if (id === null) {
    const note = await payload.create({
      collection: 'notes', depth: 0,
      data: {
        ...fields, base: baseId, status: publish ? 'published' : 'draft', restricted: false,
        publishedAt: publish ? new Date().toISOString() : null,
      },
    })
    if (publish) await audit(actor, 'note.published', `note:${note.id}`)
    return note.id
  }
  const note = await payload.findByID({ collection: 'notes', id, depth: 0, disableErrors: true })
  check(note && relationID(note.base) === baseId, '笔记不属于此知识库。')
  check(!note.restricted && note.status !== 'withdrawn', '受限或已撤回的笔记无法编辑。')
  const now = nextTimestamp(note.updatedAt, updatedAt)
  const live = note.status === 'published'
  check(!live || fields.audience === note.audience, '已发布笔记无法修改可见性。')
  const db = await database()
  const condition = `WHERE id = ? AND base_id = ? AND restricted = 0 AND status = ? AND updated_at = ?
    AND EXISTS (SELECT 1 FROM knowledge_bases WHERE id = ? AND creator_id = ? AND restricted = 0)`
  const args = [id, baseId, note.status, note.updatedAt, baseId, actor]
  const write = live && !publish
    ? db.prepare(`UPDATE notes SET draft = ?, updated_at = ? ${condition}`).bind(JSON.stringify(fields), now, ...args)
    : db.prepare(`UPDATE notes SET title = ?, summary = ?, body = ?, position = ?, audience = ?,
        status = ?, draft = NULL, published_at = ?, updated_at = ? ${condition}`)
      .bind(fields.title, fields.summary, fields.body, fields.position, fields.audience,
        publish ? 'published' : 'draft', note.publishedAt || (publish ? now : null), now, ...args)
  const [result] = await db.batch([write, ...(publish ? [transitionEvent(db, actor, 'note.published', `note:${id}`)] : [])])
  check(result.meta.changes, '笔记已发生变化，请刷新页面后重试。')
  return id
}

export async function withdrawNote(id: number, updatedAt: string) {
  const { base, note } = await ownedNote(id)
  check(!base.restricted && !note.restricted && note.status === 'published', '只能撤回未受限的已发布笔记。')
  const actor = relationID(base.creator)
  const db = await database()
  const now = nextTimestamp(note.updatedAt, updatedAt)
  const [result] = await db.batch([
    db.prepare(`UPDATE notes SET status = 'withdrawn', withdrawn_at = ?, updated_at = ?
      WHERE id = ? AND base_id = ? AND status = 'published' AND restricted = 0 AND updated_at = ?
      AND EXISTS (SELECT 1 FROM knowledge_bases WHERE id = ? AND creator_id = ? AND restricted = 0)`)
      .bind(now, now, id, base.id, updatedAt, base.id, actor),
    transitionEvent(db, actor, 'note.withdrawn', `note:${id}`),
  ])
  check(result.meta.changes, '笔记状态已变化，请刷新后重试。')
  return base.id
}
