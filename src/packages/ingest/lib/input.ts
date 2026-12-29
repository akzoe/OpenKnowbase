import { z } from 'zod'

export const id = z.union([z.int().positive(), z.string().regex(/^[1-9]\d{0,9}$/)]).transform(Number)

export const input = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('user'),
    phone: z.string().trim().max(32),
    password: z.string().min(8).max(72),
    displayName: z.string().trim().min(1).max(60).optional(),
  }),
  z.strictObject({
    type: z.literal('note'),
    knowledgeBaseId: id,
    title: z.string().trim().min(1).max(200),
    summary: z.string().trim().min(1).max(500).optional(),
    body: z.string().trim().min(1).max(200_000),
    audience: z.enum(['public', 'members']).default('public'),
  }),
  z.strictObject({
    type: z.literal('comment'),
    noteId: id,
    body: z.string().trim().min(1).max(5_000),
    authorId: id.optional(),
    authorName: z.string().trim().min(1).max(60).optional(),
  }),
])

export type WriteInput = z.infer<typeof input>
