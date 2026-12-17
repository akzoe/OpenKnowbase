import { Hono, type Context } from 'hono'
import * as kb from '@/packages/publishing/admin'
import { fail, found, id, ok, type Env } from '@/packages/http/lib/http'

export const adminKbs = new Hono<Env>()
const base = (c: Context<Env>) => id.parse(c.req.param('base'))
const item = (c: Context<Env>) => id.parse(c.req.param('item'))
const actor = (c: Context<Env>) => c.get('actor').id

async function result(c: Context<Env>, target: Parameters<typeof kb.change>[1]) {
  const data = await kb.change(actor(c), target, await c.req.raw.json().catch(() => null))
  return data
    ? ok(c, data, c.req.method === 'POST' && !c.req.path.endsWith('/restore') ? 201 : 200)
    : fail(c, 409, 'The record changed or this operation is unavailable. Check the current state.')
}

adminKbs.get('/:base', async (c) => found(c, await kb.adminBase(base(c))))
adminKbs.get('/:base/sections', async (c) =>
  found(c, (await kb.adminBase(base(c))) && (await kb.adminSections(base(c)))),
)
adminKbs.get('/:base/sections/:item', async (c) => found(c, await kb.adminSection(base(c), item(c))))
adminKbs.get('/:base/notes', async (c) =>
  found(c, (await kb.adminBase(base(c))) && (await kb.adminNotes(base(c)))),
)
adminKbs.get('/:base/notes/:item', async (c) => found(c, await kb.adminNote(base(c), item(c))))

adminKbs.post('/', c => result(c, { action: 'create' }))
adminKbs.put('/:base', c => result(c, { action: 'edit', base: base(c) }))
adminKbs.patch('/:base/sale', c => result(c, { action: 'sale', base: base(c) }))
adminKbs.delete('/:base', c => result(c, { action: 'archive', base: base(c) }))
adminKbs.post('/:base/restore', c => result(c, { action: 'restore', base: base(c) }))
adminKbs.post('/:base/sections', c => result(c, { action: 'addSection', base: base(c) }))
adminKbs.put('/:base/sections/:item', c => result(c, { action: 'editSection', base: base(c), item: item(c) }))
adminKbs.delete('/:base/sections/:item', c => result(c, { action: 'deleteSection', base: base(c), item: item(c) }))
adminKbs.post('/:base/notes', c => result(c, { action: 'addNote', base: base(c) }))
adminKbs.put('/:base/notes/:item', c => result(c, { action: 'editNote', base: base(c), item: item(c) }))
adminKbs.delete('/:base/notes/:item', c => result(c, { action: 'deleteNote', base: base(c), item: item(c) }))
