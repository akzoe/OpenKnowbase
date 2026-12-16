import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE phone_limits (
    scope TEXT PRIMARY KEY NOT NULL, requests INTEGER NOT NULL, next_send INTEGER NOT NULL,
    expires INTEGER NOT NULL
  )`)
  await db.run(sql`CREATE INDEX phone_limits_expiry ON phone_limits(expires)`)
  await db.run(sql`CREATE TABLE phone_challenges (
    scope TEXT PRIMARY KEY NOT NULL, id TEXT UNIQUE NOT NULL, purpose TEXT NOT NULL, proof TEXT NOT NULL,
    reader_id INTEGER REFERENCES users(id), attempts INTEGER NOT NULL DEFAULT 0,
    expires INTEGER NOT NULL
  )`)
  await db.run(sql`CREATE INDEX phone_challenges_expiry ON phone_challenges(expires)`)
  await db.run(sql`CREATE TABLE phone_sandbox_readers (
    reader_id INTEGER PRIMARY KEY REFERENCES users(id)
  )`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE phone_sandbox_readers`)
  await db.run(sql`DROP TABLE phone_challenges`)
  await db.run(sql`DROP TABLE phone_limits`)
}
