import { v1Response } from '@/lib/account-api'
import { viewer } from '@/lib/auth'
import { cms, database } from '@/lib/cms'
import { productDraft, relationID } from '@/lib/creator'
import type { KnowledgeBase, Note } from '@/payload-types'

function describeBase(base: KnowledgeBase) {
  const { id, title, description, category, cover, updatedAt, restricted } = base
  return { id, title, description, category, cover, updatedAt, restricted }
}

function describeProduct(base: KnowledgeBase) {
  return {
    knowledgeBaseId: base.id,
    saleState: base.saleStatus === 'active' ? 'ACTIVE' : 'STOPPED',
    saleBlocked: base.saleBlocked,
    effectiveVersionId: base.effectiveVersion ? relationID(base.effectiveVersion) : null,
    updatedAt: base.updatedAt,
  }
}

type NoteSummary = Pick<Note, 'id' | 'title' | 'audience' | 'updatedAt' | 'status'> & {
  knowledgeBaseId: number
  hasDraft: number
}

function progress(bases: KnowledgeBase[], notes: NoteSummary[]) {
  const previews = new Set<number>()
  const members = new Set<number>()
  for (const note of notes) {
    if (note.status === 'published') {
      const audience = note.audience === 'public' ? previews : members
      audience.add(note.knowledgeBaseId)
    }
  }
  // Count milestones for one base so two incomplete products cannot add up to one complete launch.
  const candidates = bases.filter(base => !base.restricted).map(base => {
    const draft = productDraft(base)
    const ready = [!!draft.description, previews.has(base.id), members.has(base.id), !!(draft.price30 || draft.price365)]
    return { id: base.id, ready, completed: ready.filter(Boolean).length }
  })
  const best = candidates.sort((a, b) => b.completed - a.completed)[0]
  const steps = [
    ['public-knowledge-base', '填写知识库简介'], ['public-preview', '发布公开笔记'],
    ['member-knowledge-note', '发布付费笔记'], ['product-draft', '配置订阅时长与价格'],
  ].map(([key, label], index) => ({ key, label, complete: best?.ready[index] ?? false }))
  return {
    steps, completed: best?.completed ?? 0, total: steps.length, complete: best?.completed === steps.length,
    nextAction: best ? { label: steps.find(step => !step.complete)?.label ?? '管理知识库', href: `/creator-products/${best.id}` }
      : { label: '创建知识库', href: '/kb-create' },
  }
}

export async function GET(request: Request) {
  try {
    const user = await viewer()
    if (!user || user.disabled) return v1Response(request, null, 401, { code: 'UNAUTHORIZED', message: '请先登录。' })
    if (user.role !== 'creator') return v1Response(request, null, 403, { code: 'FORBIDDEN', message: '需要创作者权限。' })
    const ids = new URL(request.url).searchParams.getAll('knowledgeBaseId')
    if (ids.length > 1 || (ids.length && (!/^[1-9]\d*$/.test(ids[0]) || !Number.isSafeInteger(Number(ids[0]))))) {
      return v1Response(request, null, 400, { code: 'VALIDATION_FAILED', message: '知识库编号无效。' })
    }
    const payload = await cms()
    const { docs: bases } = await payload.find({
      collection: 'knowledge-bases', depth: 0, pagination: false, sort: '-updatedAt',
      where: { creator: { equals: user.id }, ...(ids.length ? { id: { equals: Number(ids[0]) } } : {}) },
    })
    if (ids.length) {
      const base = bases[0]
      return v1Response(request, {
        knowledgeBase: base ? describeBase(base) : null,
        product: base ? { ...describeProduct(base), draft: productDraft(base) } : null,
      })
    }
    const db = await database()
    const { results: notes } = await db.prepare(`SELECT n.id, n.base_id AS knowledgeBaseId, n.title,
      n.audience, n.status, n.updated_at AS updatedAt, n.draft IS NOT NULL AS hasDraft
      FROM notes n JOIN knowledge_bases b ON n.base_id = b.id
      WHERE b.creator_id = ? AND n.restricted = 0 AND b.restricted = 0 AND n.status <> 'withdrawn'
      ORDER BY n.updated_at DESC`).bind(user.id).all<NoteSummary>()
    return v1Response(request, {
      knowledgeBases: bases.map(describeBase), products: bases.map(describeProduct),
      draftNotes: notes.filter(note => note.status === 'draft' || note.hasDraft)
        .map(({ id, knowledgeBaseId, title, updatedAt }) => ({ id, knowledgeBaseId, title, updatedAt })),
      launchProgress: progress(bases, notes),
    })
  } catch {
    return v1Response(request, null, 500, { code: 'INTERNAL_ERROR', message: '加载创作工作台失败。' })
  }
}
