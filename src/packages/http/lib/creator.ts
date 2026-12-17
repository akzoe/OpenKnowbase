import { product, note } from '@/packages/publishing/draft'
import { Hono } from 'hono'
import { z } from 'zod'
import { GET as dashboard } from '@/packages/publishing/dashboard'
import { legalVersion } from '@/packages/legal/version'
import { productWorkspace } from '@/packages/publishing/workspace'
import {
  createBase, noteDraft, ownedNote, productDraft, relationID, requestCreator,
  saveNote, saveProduct, setSale, withdrawNote,
} from '@/packages/publishing/author'
import { invitation } from '@/packages/publishing/onboarding'
import { myStatement } from '@/packages/earnings/statement'
import { body, cursor, id, ok, saved, session, type Env } from '@/packages/http/lib/http'

export const creator = new Hono<Env>()

creator.get('/invitation', session(), async c => ok(c, await invitation(c.get('actor'))))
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
creator.get('/earnings', async c => ok(c, await myStatement(cursor.parse(c.req.query('before')))))
creator.get('/knowledge-bases/:id', async c => {
  const { base, versions, notes } = await productWorkspace(id.parse(c.req.param('id')))
  return ok(c, {
    id: base.id, draft: productDraft(base), updatedAt: base.updatedAt, restricted: base.restricted,
    saleStatus: base.saleStatus, saleBlocked: base.saleBlocked,
    version: base.effectiveVersion ? relationID(base.effectiveVersion) : null,
    versions: versions.map(({id, status, reason, createdAt, title, price30, price365}) =>
      ({id, status, reason, createdAt, title, price30, price365})), notes,
  })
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
