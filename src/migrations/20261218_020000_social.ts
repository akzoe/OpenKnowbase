import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE social_identities (
    provider TEXT NOT NULL CHECK (provider IN ('google', 'apple')),
    subject_hash TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (provider, subject_hash), UNIQUE (user_id, provider)
  )`)
  await db.run(sql`CREATE TABLE social_flows (
    proof TEXT PRIMARY KEY NOT NULL, nonce TEXT NOT NULL,
    return_to TEXT NOT NULL, link_user INTEGER REFERENCES users(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
  )`)
  await db.run(sql`CREATE INDEX social_flows_expiry ON social_flows(expires)`)
  await db.run(sql`CREATE TRIGGER social_close_account AFTER UPDATE OF email ON users
    WHEN NEW.email LIKE '%@deleted.openknowbase.invalid' BEGIN
      DELETE FROM social_identities WHERE user_id = NEW.id;
      DELETE FROM social_flows WHERE link_user = NEW.id;
    END`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TRIGGER social_close_account`)
  await db.run(sql`DROP TABLE social_flows`)
  await db.run(sql`DROP TABLE social_identities`)
}
