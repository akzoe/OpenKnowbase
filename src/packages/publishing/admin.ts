import { database } from '@/packages/storage/server'
import * as store from './lib/admin'

export { adminBase, adminSections, adminSectionOptions, adminNotes, adminNote } from './lib/admin'

export async function availableCreators() {
  const db = await database()
  const rows = await db.prepare(`SELECT id, COALESCE(display_name,username,'') AS name
    FROM users WHERE role='creator' AND disabled=0 ORDER BY name,id`).all<{ id: number; name: string }>()
  return rows.results
}

export async function adminSection(base: number, id: number) {
  return (await store.adminSections(base, id))[0] ?? null
}

type Command =
  | { action: 'create' }
  | { action: 'edit' | 'sale' | 'archive' | 'restore' | 'addSection' | 'addNote'; base: number }
  | { action: 'editSection' | 'deleteSection' | 'editNote' | 'deleteNote'; base: number; item: number }

export function change(user: number, command: Command, input: unknown) {
  if (command.action === 'create') return store.createAdminBase(user, store.newBase.parse(input))
  const { base } = command
  switch (command.action) {
    case 'edit': return store.editAdminBase(user, base, store.updateBase.parse(input))
    case 'sale': return store.adminSale(user, base, store.changeSale.parse(input))
    case 'archive': return store.archiveBase(user, base, store.remove.parse(input))
    case 'restore': return store.archiveBase(user, base, store.restore.parse(input))
    case 'addSection': return store.saveSection(user, base, store.sectionFields.parse(input))
    case 'addNote': return store.saveAdminNote(user, base, store.noteFields.parse(input))
    case 'deleteSection': return store.deleteSection(user, base, command.item, store.remove.parse(input))
    case 'deleteNote': return store.deleteAdminNote(user, base, command.item, store.remove.parse(input))
    case 'editSection': {
      const data = store.editSection.parse(input)
      return store.saveSection(user, base, data, { id: command.item, updatedAt: data.updatedAt })
    }
    case 'editNote': {
      const data = store.editNote.parse(input)
      return store.saveAdminNote(user, base, data, { id: command.item, updatedAt: data.updatedAt })
    }
  }
}
