'use server'

import { viewer } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'
import { opening } from '@/packages/reading/note'

export async function recordOpening(noteId: number) {
  if (!Number.isSafeInteger(noteId) || noteId <= 0 || !(await viewer())) return false
  const openedAt = new Date().toISOString()
  const access = await opening(noteId)
  if (!access) return false
  const { reader, base, audience } = access
  // A public sample must not displace a member note on another device.
  const db = await database()
  await db.prepare(`
    INSERT INTO reading_history (key, reader_id, base_id, note_id, opened_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET note_id = excluded.note_id, opened_at = excluded.opened_at,
      updated_at = excluded.updated_at
    WHERE excluded.opened_at >= reading_history.opened_at
      AND (? = 'members' OR NOT EXISTS (
        SELECT 1 FROM notes n WHERE n.id = reading_history.note_id AND n.base_id = excluded.base_id
          AND n.audience = 'members' AND n.status IN ('published', 'withdrawn') AND n.restricted = 0
      ))
  `).bind(`${reader}:${base}`, reader, base, noteId, openedAt, openedAt, openedAt, audience).run()
  return true
}
