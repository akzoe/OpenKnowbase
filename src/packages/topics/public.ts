import type { KnowledgeBase } from '@/payload-types'
import { database } from '@/packages/storage/server'

type Topic = {
  name: string
  slug: string
  description: string | null
  icon: string | null
  color: string | null
}

// Match SQLite NOCASE. Metadata never creates a listing for an unused category.
export const categoryKey = (name: string) => name.replace(/[A-Z]/g, (letter) => letter.toLowerCase())

export async function publicCategories(bases: KnowledgeBase[]) {
  if (bases.length === 0) return []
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
