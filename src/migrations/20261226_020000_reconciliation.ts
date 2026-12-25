import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE INDEX orders_paid_at_idx ON orders(paid_at) WHERE paid_at IS NOT NULL`)
  // The UNIQUE autoindexes include every NULL, so with no historical refunds their
  // statistics make refund_id look unselective and SQLite scans per candidate key.
  // Partial indexes over the non-NULL values keep lookups selective at any refund rate.
  await db.run(sql`CREATE INDEX ledger_payment_intent_idx ON payment_ledger(payment_intent) WHERE payment_intent IS NOT NULL`)
  await db.run(sql`CREATE INDEX ledger_refund_id_idx ON payment_ledger(refund_id) WHERE refund_id IS NOT NULL`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX orders_paid_at_idx`)
  await db.run(sql`DROP INDEX ledger_payment_intent_idx`)
  await db.run(sql`DROP INDEX ledger_refund_id_idx`)
}
