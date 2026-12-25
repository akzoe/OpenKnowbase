import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  // A second equality key keeps SQLite from preferring base_status_position_idx for cardsFor.
  // The implicit rowid breaks ties on position by note id.
  await db.run(sql`CREATE INDEX notes_public_sample_idx ON notes(base_id, restricted, position)
    WHERE status = 'published' AND audience = 'public' AND restricted = 0`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX notes_public_sample_idx`)
}
