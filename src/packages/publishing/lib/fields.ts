import type { KnowledgeBase, Note } from '@/payload-types'
import { priceInFen } from '../price'

export const limits = { title: 120, description: 3000, category: 40, noteTitle: 160, summary: 500, body: 100_000 } as const

export type ProductDraft = Pick<KnowledgeBase, 'title' | 'description' | 'category' | 'price30' | 'price365'>
export type NoteDraft = Pick<Note, 'title' | 'summary' | 'body' | 'position' | 'audience'>

export class CreatorError extends Error {}

export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new CreatorError(message)
}

// Preserve the timestamp from the rendered form through the conditional write.
// Changes in a different tab must not be overwritten by a stale submit.
export function nextTimestamp(current: string, expected: string | null) {
  check(current === expected, 'This content changed elsewhere. Copy any unsaved changes, then refresh.')
  return new Date(Math.max(Date.now(), Date.parse(current) + 1)).toISOString()
}

export function text(value: string, name: string, limit: number) {
  check(typeof value === 'string' && value.trim(), `${name} is required.`)
  check(value.trim().length <= limit, `${name} must be at most ${limit} characters.`)
  return value.trim()
}

export function yuanToFen(input: string) {
  const result = priceInFen(input)
  check(result !== null, 'Enter a nonnegative price with up to two decimal places.')
  return result
}

export function productFields(input: ProductDraft): ProductDraft {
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

export function noteFields(input: NoteDraft): NoteDraft {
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
