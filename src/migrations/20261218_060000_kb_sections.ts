import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE knowledge_bases ADD COLUMN archived_at TEXT`)
  await db.run(sql`CREATE TABLE kb_sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT, base_id INTEGER NOT NULL REFERENCES knowledge_bases(id),
    title TEXT NOT NULL COLLATE NOCASE, position INTEGER NOT NULL CHECK(position >= 0),
    updated_at TEXT NOT NULL, UNIQUE(base_id, title)
  )`)
  await db.run(sql`ALTER TABLE notes ADD COLUMN section_id INTEGER REFERENCES kb_sections(id) ON DELETE SET NULL`)
  await db.run(sql`CREATE INDEX notes_section_idx ON notes(section_id)`)
  await db.run(sql`CREATE TRIGGER notes_section_insert BEFORE INSERT ON notes
    WHEN NEW.section_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM kb_sections WHERE id=NEW.section_id AND base_id=NEW.base_id)
    BEGIN SELECT RAISE(ABORT, 'Invalid note section'); END`)
  await db.run(sql`CREATE TRIGGER notes_section_update BEFORE UPDATE OF section_id, base_id ON notes
    WHEN NEW.section_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM kb_sections WHERE id=NEW.section_id AND base_id=NEW.base_id)
    BEGIN SELECT RAISE(ABORT, 'Invalid note section'); END`)
  await db.run(sql`CREATE TRIGGER archive_stops_sales BEFORE UPDATE ON knowledge_bases
    WHEN NEW.archived_at IS NOT NULL AND NEW.sale_status <> 'stopped'
    BEGIN SELECT RAISE(ABORT, 'Archived knowledge base'); END`)
  await db.run(sql`CREATE TRIGGER archive_stops_new_notes BEFORE INSERT ON notes
    WHEN EXISTS (SELECT 1 FROM knowledge_bases WHERE id=NEW.base_id AND archived_at IS NOT NULL)
    BEGIN SELECT RAISE(ABORT, 'Archived knowledge base'); END`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  if (await db.get(sql`SELECT id FROM knowledge_bases WHERE archived_at IS NOT NULL
    UNION ALL SELECT id FROM kb_sections LIMIT 1`)) throw new Error('请先恢复知识库并清空栏目')
  await db.run(sql`DROP TRIGGER archive_stops_new_notes`)
  await db.run(sql`DROP TRIGGER archive_stops_sales`)
  await db.run(sql`DROP TRIGGER notes_section_update`)
  await db.run(sql`DROP TRIGGER notes_section_insert`)
  await db.run(sql`DROP INDEX notes_section_idx`)
  await db.run(sql`ALTER TABLE notes DROP COLUMN section_id`)
  await db.run(sql`DROP TABLE kb_sections`)
  await db.run(sql`ALTER TABLE knowledge_bases DROP COLUMN archived_at`)
}
