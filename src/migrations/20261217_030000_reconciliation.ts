import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE reconciliation_runs (
    id TEXT PRIMARY KEY NOT NULL, day TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('live','test')),
    actor_id INTEGER NOT NULL REFERENCES users(id), pages INTEGER NOT NULL,
    summary TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    CHECK ((pages=0 AND summary IS NULL) OR (pages>0 AND summary IS NOT NULL AND json_valid(summary)))
  )`)
  await db.run(sql`CREATE TABLE reconciliation_items (
    id INTEGER PRIMARY KEY, run_id TEXT NOT NULL REFERENCES reconciliation_runs(id),
    difference INTEGER NOT NULL CHECK(difference IN (0,1)), snapshot TEXT NOT NULL CHECK(json_valid(snapshot))
  )`)
  await db.run(sql`CREATE INDEX reconciliation_list ON reconciliation_items(run_id,difference DESC,id)`)
  await db.run(sql`CREATE TABLE reconciliation_reviews (
    item_id INTEGER PRIMARY KEY REFERENCES reconciliation_items(id), actor_id INTEGER NOT NULL REFERENCES users(id),
    note TEXT NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 500),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`)
  await db.run(sql`CREATE TRIGGER reconciliation_runs_no_update BEFORE UPDATE ON reconciliation_runs
    BEGIN SELECT RAISE(ABORT, 'Immutable reconciliation'); END`)
  await db.run(sql`CREATE TRIGGER reconciliation_runs_no_delete BEFORE DELETE ON reconciliation_runs
    BEGIN SELECT RAISE(ABORT, 'Immutable reconciliation'); END`)
  await db.run(sql`CREATE TRIGGER reconciliation_items_no_update BEFORE UPDATE ON reconciliation_items
    BEGIN SELECT RAISE(ABORT, 'Immutable reconciliation'); END`)
  await db.run(sql`CREATE TRIGGER reconciliation_items_no_delete BEFORE DELETE ON reconciliation_items
    BEGIN SELECT RAISE(ABORT, 'Immutable reconciliation'); END`)
  await db.run(sql`CREATE TRIGGER reconciliation_reviews_no_update BEFORE UPDATE ON reconciliation_reviews
    BEGIN SELECT RAISE(ABORT, 'Immutable reconciliation'); END`)
  await db.run(sql`CREATE TRIGGER reconciliation_reviews_no_delete BEFORE DELETE ON reconciliation_reviews
    BEGIN SELECT RAISE(ABORT, 'Immutable reconciliation'); END`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE reconciliation_reviews`)
  await db.run(sql`DROP TABLE reconciliation_items`)
  await db.run(sql`DROP TABLE reconciliation_runs`)
}
