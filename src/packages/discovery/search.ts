import { publicCategories, categoryKey } from '@/packages/topics/public'
import { cardBadges } from './lib/badges'
import { listBases, relationId } from '@/packages/reading/catalog'
import { database } from '@/packages/storage/server'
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

export async function cardsFor(bases: KnowledgeBase[]) {
  if (bases.length === 0) return []
  const { badges, readerId } = await cardBadges(bases.map((base) => base.id))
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
      viewerOwnsKnowledgeBase: readerId === relationId(base.creator),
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
