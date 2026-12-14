'use server'

import { viewer } from '@/lib/auth'
import { database } from '@/lib/cms'
import { noteAccess } from '@/lib/reading'

export async function recordOpening(noteId: number) {
  if (!Number.isSafeInteger(noteId) || noteId <= 0 || !(await viewer())) return
  const openedAt = new Date().toISOString()
  const access = await noteAccess(noteId)
  if (access?.kind !== 'full' || !access.readerId || access.isOwner) return

  const reader = access.readerId
  const base = access.base.id
  // One resume point per reader and base. A slower request must not replace a newer opening.
  const db = await database()
  await db.prepare(`
    INSERT INTO reading_history (key, reader_id, base_id, note_id, opened_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET note_id = excluded.note_id, opened_at = excluded.opened_at,
      updated_at = excluded.updated_at
    WHERE excluded.opened_at >= reading_history.opened_at
  `).bind(`${reader}:${base}`, reader, base, noteId, openedAt, openedAt, openedAt).run()
}
