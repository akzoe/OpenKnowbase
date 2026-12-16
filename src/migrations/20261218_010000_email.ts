import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE email_limits (
    scope TEXT PRIMARY KEY NOT NULL, requests INTEGER NOT NULL, next_send INTEGER NOT NULL,
    expires INTEGER NOT NULL
  )`)
  await db.run(sql`CREATE INDEX email_limits_expiry ON email_limits(expires)`)
  await db.run(sql`CREATE TABLE email_challenges (
    scope TEXT PRIMARY KEY NOT NULL, id TEXT UNIQUE NOT NULL, purpose TEXT NOT NULL, proof TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id), attempts INTEGER NOT NULL DEFAULT 0,
    expires INTEGER NOT NULL
  )`)
  await db.run(sql`CREATE INDEX email_challenges_expiry ON email_challenges(expires)`)
  await db.run(sql`CREATE INDEX email_challenges_user ON email_challenges(user_id)`)
  await db.run(sql`CREATE TABLE email_sandbox_users (
    user_id INTEGER PRIMARY KEY REFERENCES users(id)
  )`)
  await db.run(sql`CREATE TRIGGER email_close_account AFTER UPDATE OF email ON users
    WHEN NEW.email LIKE '%@deleted.openknowbase.invalid' BEGIN
      DELETE FROM email_challenges WHERE user_id = NEW.id;
      DELETE FROM email_sandbox_users WHERE user_id = NEW.id;
    END`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TRIGGER email_close_account`)
  await db.run(sql`DROP TABLE email_sandbox_users`)
  await db.run(sql`DROP TABLE email_challenges`)
  await db.run(sql`DROP TABLE email_limits`)
}
