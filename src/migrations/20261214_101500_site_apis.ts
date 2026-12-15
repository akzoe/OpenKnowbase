import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

// Private tables accessed only through the site's server-side APIs.
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE categories (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    icon TEXT,
    color TEXT DEFAULT '#10b981',
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`)
  await db.run(sql`CREATE INDEX categories_active_sort_idx ON categories (is_active, sort_order)`)

  await db.run(sql`CREATE TABLE reports (
    id TEXT PRIMARY KEY NOT NULL,
    reporter_id INTEGER NOT NULL REFERENCES users(id),
    target_type TEXT NOT NULL CHECK (target_type IN ('KNOWLEDGE_NOTE', 'USER')),
    target_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING'
      CHECK (status IN ('PENDING', 'REVIEWED', 'RESOLVED', 'DISMISSED')),
    reviewed_at TEXT,
    reviewed_by INTEGER REFERENCES users(id),
    review_note TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`)
  await db.run(sql`CREATE INDEX reports_status_time_idx ON reports (status, created_at)`)
  await db.run(sql`CREATE INDEX reports_target_idx ON reports (target_type, target_id)`)
  await db.run(sql`CREATE INDEX reports_reporter_idx ON reports (reporter_id)`)

  // Only anonymous journey IDs and aggregate result counts are retained for searches.
  await db.run(sql`CREATE TABLE discovery_events (
    id INTEGER PRIMARY KEY,
    event_name TEXT NOT NULL CHECK (event_name IN (
      'discovery_impression', 'discovery_click', 'discovery_search_submit', 'discovery_no_results'
    )),
    journey_id TEXT NOT NULL CHECK (length(journey_id) = 36),
    knowledge_base_id INTEGER REFERENCES knowledge_bases(id) ON DELETE SET NULL,
    result_count INTEGER CHECK (result_count BETWEEN 0 AND 1000),
    created_at INTEGER NOT NULL
  )`)
  await db.run(sql`CREATE INDEX discovery_events_journey_time ON discovery_events (journey_id, created_at)`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE discovery_events`)
  await db.run(sql`DROP TABLE reports`)
  await db.run(sql`DROP TABLE categories`)
}
