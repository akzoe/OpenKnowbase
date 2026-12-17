import { viewer } from '@/lib/auth'
import { listBases, relationId } from '@/lib/catalog'
import { database } from '@/lib/cms'
import type { KnowledgeBase } from '@/payload-types'

export type Query = Record<string, string | string[] | undefined>
export type DiscoveryOptions = ReturnType<typeof optionsFor>
export type CardData = Awaited<ReturnType<typeof cardsFor>>[number]
export const loadError = 'Couldn’t load knowledge bases. Try again later.'

function first(value: Query[string], limit = 80) {
  return ((Array.isArray(value) ? value[0] : value) ?? '').trim().slice(0, limit)
}

export function optionsFor(query: Query) {
  const page = Number(first(query.page))
  return {
    q: first(query.q),
    category: first(query.category, 128),
    sort: first(query.sort) === 'latest' ? 'latest' : 'popular',
    page: Number.isSafeInteger(page) && page > 0 ? Math.min(page, 50) : 1,
  }
}

export function catalogLink({ q, category, sort, page }: DiscoveryOptions) {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (category) params.set('category', category)
  if (sort === 'latest') params.set('sort', sort)
  if (page > 1) params.set('page', String(page))
  return params.size ? `/?${params}` : '/'
}

export function creatorId(base: KnowledgeBase) {
  return relationId(base.creator)
}

export function coverPath(value?: string | null) {
  return value && /^\/covers\/[a-z0-9_-]+\.(svg|png|webp|jpe?g)$/i.test(value) ? value : null
}

export function termsFor(base: KnowledgeBase) {
  if (base.saleStatus !== 'active' || base.saleBlocked || base.restricted || !base.effectiveVersion) return []
  return [
    { termDays: 30, priceMinorUnits: base.price30, currency: 'CNY' },
    { termDays: 365, priceMinorUnits: base.price365, currency: 'CNY' },
  ].filter((term) => term.priceMinorUnits > 0)
}

export function price(fen: number) {
  return `¥${(fen / 100).toFixed(fen % 100 ? 2 : 0)}`
}

// These badges are a display hint only. The reader checks access independently.
type Badge = {
  id: number
  username: string | null
  displayName: string | null
  subscribed: number
  noteCount: number
  sampleId: number | null
  sampleTitle: string | null
}

// Bind the whole page once to stay below D1's parameter limit, including on long feeds.
export async function cardsFor(bases: KnowledgeBase[]) {
  const [reader, db] = await Promise.all([viewer(), database()])
  const now = new Date().toISOString()
  const { results } = await db.prepare(`
    SELECT b.id, u.username, u.display_name AS displayName, EXISTS (
      SELECT 1 FROM grants g JOIN orders o ON o.id = g.order_id
      WHERE g.base_id = b.id AND g.buyer_id = ? AND g.starts_at <= ? AND g.ends_at > ?
        AND (g.revoked_at IS NULL OR g.revoked_at > ?) AND o.status = 'paid'
        AND o.paid_at IS NOT NULL AND o.buyer_id = g.buyer_id AND o.base_id = g.base_id
    ) AS subscribed, (
      SELECT COUNT(*) FROM notes n WHERE n.base_id = b.id AND n.status = 'published' AND n.restricted = 0
    ) AS noteCount, sample.id AS sampleId, sample.title AS sampleTitle
    FROM knowledge_bases b JOIN users u ON b.creator_id = u.id
    LEFT JOIN notes sample ON sample.id = (
      SELECT n.id FROM notes n
      WHERE n.base_id = b.id AND n.status = 'published' AND n.audience = 'public' AND n.restricted = 0
        AND u.username <> '' AND EXISTS (
          SELECT 1 FROM product_versions v WHERE v.id = b.effective_version_id AND v.base_id = b.id
            AND v.status = 'approved' AND (v.price30 > 0 OR v.price365 > 0)
        )
      ORDER BY n.position, n.id LIMIT 1
    )
    WHERE u.role = 'creator' AND u.disabled = 0 AND b.restricted = 0 AND b.sale_blocked = 0
      AND b.sale_status = 'active' AND b.effective_version_id IS NOT NULL
      AND b.id IN (SELECT value FROM json_each(?))
  `).bind(reader?.id ?? null, now, now, now, JSON.stringify(bases.map((base) => base.id))).all<Badge>()
  const badges = new Map(results.map((badge) => [badge.id, badge]))
  return bases.filter((base) => badges.has(base.id)).map((base) => {
    const badge = badges.get(base.id)!
    const terms = termsFor(base).sort((a, b) => a.priceMinorUnits - b.priceMinorUnits)
    return {
      id: String(base.id),
      versionId: base.effectiveVersion ? relationId(base.effectiveVersion) : null,
      title: base.title,
      description: base.description,
      category: base.category,
      noteCount: badge.noteCount,
      publicNote: badge.sampleId ? { id: badge.sampleId, title: badge.sampleTitle?.trim() || 'Untitled note' } : null,
      coverImage: coverPath(base.cover),
      user: badge.username ? {
        username: badge.username, displayName: badge.displayName?.trim() || badge.username, avatar: null,
      } : null,
      purchaseHint: terms[0] ?? null,
      readerGrantCurrent: !!badge.subscribed,
      viewerOwnsKnowledgeBase: reader?.id === creatorId(base),
    }
  })
}

// The reading history has one row per reader and base. Keep counts server-side.
async function readerCounts() {
  const db = await database()
  const { results } = await db.prepare(
    'SELECT base_id, COUNT(*) AS readers FROM reading_history GROUP BY base_id',
  ).all<{ base_id: number; readers: number }>()
  return new Map(results.map(({ base_id, readers }) => [base_id, readers]))
}

type Topic = {
  name: string
  slug: string
  description: string | null
  icon: string | null
  color: string | null
}

// Match SQLite NOCASE. Metadata never creates a listing for an unused category.
const categoryKey = (name: string) => name.replace(/[A-Z]/g, (letter) => letter.toLowerCase())

async function publicCategories(bases: KnowledgeBase[]) {
  const db = await database()
  const { results } = await db.prepare(`
    SELECT name, slug, description, icon, color, is_active FROM categories ORDER BY sort_order, name
  `).all<Topic & { is_active: number }>()
  const used = new Map<string, { name: string; kbCount: number }>()
  for (const base of bases) {
    const key = categoryKey(base.category)
    const previous = used.get(key)
    if (previous) previous.kbCount++
    else if (key) used.set(key, { name: base.category, kbCount: 1 })
  }
  const topics: (Topic & { kbCount: number })[] = []
  const reserved = new Set(used.keys())
  for (const { name, slug, description, icon, color, is_active } of results) {
    const key = categoryKey(name)
    const match = used.get(key)
    if (!match) continue
    used.delete(key)
    if (!is_active) continue
    // Never let a custom slug hijack another category's existing name-based links.
    const publicSlug = reserved.has(categoryKey(slug)) && categoryKey(slug) !== key ? match.name : slug
    topics.push({ name, slug: publicSlug, description, icon, color, kbCount: match.kbCount })
  }
  for (const { name, kbCount } of used.values()) {
    topics.push({ name, slug: name, description: null, icon: null, color: null, kbCount })
  }
  return topics
}

export async function discover({ q, category, sort, page }: DiscoveryOptions) {
  const bases = await listBases()
  const categories = await publicCategories(bases)
  const selected = categories.find(({ name, slug }) => slug === category || categoryKey(name) === categoryKey(category))
  const term = q.normalize('NFKC').toLowerCase()
  const matches = bases.filter((base) =>
    (!category || (selected && categoryKey(base.category) === categoryKey(selected.name))) &&
    (!term || [base.title, base.description].some((text) => text.normalize('NFKC').toLowerCase().includes(term))),
  )
  if (sort === 'popular' && matches.length > 1) {
    const counts = await readerCounts()
    matches.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.id - b.id)
  }
  // Like the original feed, each additional page keeps earlier results visible.
  const limit = page * 6
  const knowledgeBases = await cardsFor(matches.slice(0, limit))
  const hasUndisplayedMatches = matches.length > limit
  return {
    categories, knowledgeBases, hasUndisplayedMatches,
    hasMore: page < 50 && hasUndisplayedMatches,
    selectedCategory: selected ?? null,
  }
}
