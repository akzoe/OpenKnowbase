import { Hono } from 'hono'
import { z } from 'zod'
import { GET as dashboard } from '@/app/(frontend)/api/v1/creator/dashboard/route'
import { legalVersion } from '@/app/(frontend)/legal/version'
import { cms } from '@/lib/cms'
import { sandboxEnabled } from '@/lib/commerce'
import {
  createBase, noteDraft, ownedBase, ownedNote, productDraft, relationID, requestCreator,
  saveNote, saveProduct, setSale, withdrawNote,
} from '@/lib/creator'
import { myStatement, myTerms } from '@/lib/earnings'
import { body, cursor, id, ok, saved, session, type Env } from './http'

export const creator = new Hono<Env>()

creator.get('/invitation', session(), async c => ok(c, {
  terms: await myTerms(), requested: c.get('actor').creatorRequested, legalVersion,
}))
creator.post('/applications', session('reader'), async c => {
  const input = await body(c, z.strictObject({
    invitation: z.int().positive(), agree: z.literal(true), legalVersion: z.literal(legalVersion),
    displayName: z.string().max(40), username: z.string().max(30), bio: z.string().max(300),
  }))
  await requestCreator(input.displayName, input.username, input.bio, input.invitation)
  return ok(c, { status: 'requested' }, 201)
})

creator.use('*', session('creator'))
creator.get('/dashboard', c => dashboard(c.req.raw))
creator.get('/earnings', async c => ok(c, await myStatement(sandboxEnabled(), cursor.parse(c.req.query('before')))))
creator.get('/knowledge-bases/:id', async c => {
  const base = await ownedBase(id.parse(c.req.param('id')))
  const payload = await cms()
  const where = { base: { equals: base.id } }
  const [versions, notes] = await Promise.all([
    payload.find({
      collection: 'product-versions', where, depth: 0, sort: '-id', limit: 5,
      select: { status: true, reason: true, createdAt: true, title: true, price30: true, price365: true },
    }),
    payload.find({
      collection: 'notes', where, depth: 0, sort: ['position', 'id'], pagination: false,
      select: { title: true, status: true, restricted: true, audience: true, position: true, updatedAt: true },
    }),
  ])
  return ok(c, {
    id: base.id, draft: productDraft(base), updatedAt: base.updatedAt, restricted: base.restricted,
    saleStatus: base.saleStatus, saleBlocked: base.saleBlocked,
    version: base.effectiveVersion ? relationID(base.effectiveVersion) : null,
    versions: versions.docs, notes: notes.docs,
  })
})

const product = z.strictObject({
  title: z.string().trim().min(1).max(120), description: z.string().trim().min(1).max(3000),
  category: z.string().trim().min(1).max(40), price30: z.int().nonnegative(), price365: z.int().nonnegative(),
})
const updatedAt = z.string().min(1).max(64)
creator.post('/knowledge-bases', async c => {
  const base = await createBase(await body(c, product))
  return ok(c, { id: base.id, updatedAt: base.updatedAt }, 201)
})
creator.put('/knowledge-bases/:id', async c => {
  const { submit, updatedAt: expected, ...fields } = await body(c, product.extend({ submit: z.boolean(), updatedAt }))
  await saveProduct(id.parse(c.req.param('id')), fields, submit, expected)
  return saved(c)
})
creator.patch('/knowledge-bases/:id/sale', async c => {
  const input = await body(c, z.strictObject({ version: z.int().positive(), status: z.enum(['active', 'stopped']) }))
  await setSale(id.parse(c.req.param('id')), input.version, input.status)
  return saved(c)
})

const note = z.strictObject({
  title: z.string().trim().min(1).max(160), summary: z.string().trim().min(1).max(500),
  body: z.string().trim().min(1).max(100_000), position: z.int().nonnegative(),
  audience: z.enum(['public', 'members']), publish: z.boolean(),
})
creator.get('/notes/:id', async c => {
  const { note, base } = await ownedNote(id.parse(c.req.param('id')))
  return ok(c, {
    id: note.id, baseId: base.id, updatedAt: note.updatedAt, status: note.status,
    restricted: note.restricted || base.restricted, draft: noteDraft(note),
  })
})
creator.post('/knowledge-bases/:id/notes', async c => {
  const { publish, ...fields } = await body(c, note)
  const noteId = await saveNote(id.parse(c.req.param('id')), null, fields, publish, null)
  return ok(c, { id: noteId }, 201)
})
creator.put('/notes/:id', async c => {
  const { baseId, publish, updatedAt: expected, ...fields } = await body(c, note.extend({ baseId: z.int().positive(), updatedAt }))
  const noteId = await saveNote(baseId, id.parse(c.req.param('id')), fields, publish, expected)
  return ok(c, { id: noteId })
})
creator.post('/notes/:id/withdraw', async c => {
  const input = await body(c, z.strictObject({ updatedAt, confirm: z.literal(true) }))
  await withdrawNote(id.parse(c.req.param('id')), input.updatedAt)
  return saved(c)
})
