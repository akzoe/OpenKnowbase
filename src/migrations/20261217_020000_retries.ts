import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE payment_ledger ADD COLUMN retry_at INTEGER`)
  await db.run(sql`ALTER TABLE payment_ledger ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0`)
  await db.run(sql`ALTER TABLE payment_ledger ADD COLUMN refund_busy_until INTEGER`)
  await db.run(sql`CREATE INDEX ledger_due ON payment_ledger(retry_at, reference) WHERE retry_at IS NOT NULL`)
  await db.run(sql`UPDATE payment_ledger SET retry_at=0 WHERE issue IS NULL AND EXISTS (
    SELECT 1 FROM orders o WHERE o.reference=payment_ledger.reference AND o.provider='stripe' AND (
      (o.status='pending' AND started_at IS NOT NULL) OR (o.status='paid' AND refund_status='processing')
    ))`)
  await db.run(sql`CREATE TRIGGER stop_payment_retry AFTER UPDATE OF status ON orders
    WHEN OLD.status='pending' AND NEW.status IN ('paid','cancelled') AND NEW.provider='stripe'
    BEGIN
      UPDATE payment_ledger SET retry_at=NULL, issue=NULL WHERE reference=NEW.reference;
    END`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TRIGGER stop_payment_retry`)
  await db.run(sql`DROP INDEX ledger_due`)
  await db.run(sql`ALTER TABLE payment_ledger DROP COLUMN refund_busy_until`)
  await db.run(sql`ALTER TABLE payment_ledger DROP COLUMN retry_count`)
  await db.run(sql`ALTER TABLE payment_ledger DROP COLUMN retry_at`)
}
