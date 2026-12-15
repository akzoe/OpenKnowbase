import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

// These tables are private to the subsite service. They do not expose Payload CRUD routes.
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE subsites (
    id TEXT PRIMARY KEY NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    revision INTEGER NOT NULL,
    state TEXT NOT NULL,
    mutation_id TEXT NOT NULL
  )`)
  await db.run(sql`CREATE TABLE subsite_changes (
    id TEXT PRIMARY KEY NOT NULL,
    subsite_id TEXT NOT NULL REFERENCES subsites(id),
    revision INTEGER NOT NULL,
    actor_id TEXT NOT NULL,
    action TEXT NOT NULL,
    audit TEXT NOT NULL,
    version_no INTEGER,
    snapshot TEXT,
    request_key TEXT,
    request_hash TEXT,
    result TEXT,
    UNIQUE (subsite_id, revision),
    UNIQUE (subsite_id, version_no),
    UNIQUE (actor_id, request_key)
  )`)
  await db.run(sql`CREATE TRIGGER subsite_changes_no_update BEFORE UPDATE ON subsite_changes
    BEGIN SELECT RAISE(ABORT, 'Immutable subsite change'); END`)
  await db.run(sql`CREATE TRIGGER subsite_changes_no_delete BEFORE DELETE ON subsite_changes
    BEGIN SELECT RAISE(ABORT, 'Immutable subsite change'); END`)
  await db.run(sql`CREATE TABLE subsite_views (
    id TEXT PRIMARY KEY NOT NULL,
    subsite_id TEXT NOT NULL REFERENCES subsites(id),
    page_id TEXT,
    viewer_id TEXT,
    path TEXT NOT NULL,
    viewed_at TEXT NOT NULL
  )`)
  await db.run(sql`CREATE INDEX subsite_views_time_idx ON subsite_views (subsite_id, viewed_at)`)
  await db.run(sql`CREATE TABLE subsite_orders (
    order_number TEXT PRIMARY KEY NOT NULL,
    subsite_id TEXT NOT NULL REFERENCES subsites(id),
    attributed_at TEXT NOT NULL
  )`)
  await db.run(sql`CREATE INDEX subsite_orders_time_idx ON subsite_orders (subsite_id, attributed_at)`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE subsite_orders`)
  await db.run(sql`DROP TABLE subsite_views`)
  await db.run(sql`DROP TABLE subsite_changes`)
  await db.run(sql`DROP TABLE subsites`)
}
