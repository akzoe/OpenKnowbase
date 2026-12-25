import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE INDEX reading_history_reader_base_idx ON reading_history(reader_id, base_id)`)
  await db.run(sql`CREATE INDEX notes_published_updates_idx ON notes(base_id, published_at)
    WHERE status = 'published' AND restricted = 0`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX notes_published_updates_idx`)
  await db.run(sql`DROP INDEX reading_history_reader_base_idx`)
}
