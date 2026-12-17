import { z } from 'zod'

export const limits = { title: 120, description: 3000, category: 40, noteTitle: 160, summary: 500, body: 100_000 } as const

export const product = z.strictObject({
  title: z.string().trim().min(1).max(limits.title), description: z.string().trim().min(1).max(limits.description),
  category: z.string().trim().min(1).max(limits.category), price30: z.int().nonnegative(), price365: z.int().nonnegative(),
})
export const note = z.strictObject({
  title: z.string().trim().min(1).max(limits.noteTitle), summary: z.string().trim().min(1).max(limits.summary),
  body: z.string().trim().min(1).max(limits.body), position: z.int().nonnegative(),
  audience: z.enum(['public', 'members']), publish: z.boolean(),
})
