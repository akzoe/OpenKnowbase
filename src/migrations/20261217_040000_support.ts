import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE order_support (
    id TEXT PRIMARY KEY NOT NULL,
    reporter_id INTEGER NOT NULL REFERENCES users(id),
    order_id INTEGER NOT NULL REFERENCES orders(id),
    reason TEXT NOT NULL CHECK (reason IN ('SERVICE', 'APPEAL')),
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','REVIEWED','RESOLVED','DISMISSED')),
    reviewed_by INTEGER REFERENCES users(id), reviewed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`)
  await db.run(sql`CREATE INDEX order_support_reader ON order_support(reporter_id, created_at)`)
  await db.run(sql`CREATE UNIQUE INDEX order_support_open ON order_support(order_id, reason)
    WHERE status IN ('PENDING','REVIEWED')`)
  await db.run(sql`CREATE TABLE support_replies (
    id INTEGER PRIMARY KEY,
    report_id TEXT REFERENCES reports(id), order_support_id TEXT REFERENCES order_support(id),
    status TEXT NOT NULL CHECK (status IN ('REVIEWED','RESOLVED','DISMISSED')),
    reply TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    CHECK ((report_id IS NULL) <> (order_support_id IS NULL))
  )`)
  await db.run(sql`CREATE INDEX support_report_replies ON support_replies(report_id, id)`)
  await db.run(sql`CREATE INDEX support_order_replies ON support_replies(order_support_id, id)`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE support_replies`)
  await db.run(sql`DROP TABLE order_support`)
}
