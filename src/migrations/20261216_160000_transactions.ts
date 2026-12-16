import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE payment_ledger (
    reference TEXT PRIMARY KEY NOT NULL REFERENCES orders(reference),
    started_at TEXT, session_id TEXT UNIQUE, payment_intent TEXT UNIQUE,
    refund_status TEXT CHECK (refund_status IN ('requested','rejected','processing','failed','succeeded')),
    reason TEXT, reviewer_id INTEGER REFERENCES users(id), review_note TEXT, reviewed_at TEXT,
    refund_id TEXT UNIQUE, issue TEXT,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`)
  await db.run(sql`CREATE INDEX ledger_queue ON payment_ledger(refund_status, updated_at)`)
  await db.run(sql`CREATE INDEX order_audit_history ON audit_events(target, id)`)
  await db.run(sql`CREATE TABLE payment_events (
    id INTEGER PRIMARY KEY, reference TEXT, action TEXT NOT NULL, detail TEXT,
    actor_id INTEGER REFERENCES users(id), event_id TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`)
  await db.run(sql`CREATE INDEX payment_history ON payment_events(reference, id)`)
  await db.run(sql`CREATE TRIGGER payment_events_no_update BEFORE UPDATE ON payment_events
    BEGIN SELECT RAISE(ABORT, 'Immutable payment event'); END`)
  await db.run(sql`CREATE TRIGGER payment_events_no_delete BEFORE DELETE ON payment_events
    BEGIN SELECT RAISE(ABORT, 'Immutable payment event'); END`)
  await db.run(sql`CREATE TRIGGER refund_history AFTER UPDATE OF refund_status ON payment_ledger
    WHEN NEW.refund_status IS NOT OLD.refund_status
    BEGIN
      INSERT INTO audit_events(actor_id, action, target, reason)
        SELECT CASE WHEN NEW.refund_status = 'requested' THEN buyer_id ELSE NEW.reviewer_id END,
          CASE WHEN NEW.refund_status = 'succeeded' THEN 'order.refund' ELSE 'refund.' || NEW.refund_status END,
          'orders:' || reference, CASE WHEN NEW.refund_status = 'requested' THEN NEW.reason ELSE NEW.review_note END
        FROM orders WHERE reference = NEW.reference;
    END`)
  await db.run(sql`CREATE TRIGGER apply_confirmed_refund AFTER UPDATE OF refund_status ON payment_ledger
    WHEN NEW.refund_status = 'succeeded' AND OLD.refund_status IS NOT 'succeeded'
    BEGIN
      SELECT CASE WHEN OLD.refund_status NOT IN ('processing','failed') OR OLD.refund_status IS NULL OR NOT EXISTS (
        SELECT 1 FROM orders o JOIN grants g ON g.order_id=o.id AND g.buyer_id=o.buyer_id AND g.base_id=o.base_id
        WHERE o.reference=NEW.reference AND o.status='paid' AND g.revoked_at IS NULL
          AND (o.provider='sandbox' OR (o.provider='stripe' AND NEW.refund_id IS NOT NULL AND NEW.payment_intent IS NOT NULL))
      ) THEN RAISE(ABORT, 'Invalid refund transition') END;
      UPDATE grants SET revoked_at=NEW.updated_at, updated_at=NEW.updated_at
        WHERE order_id=(SELECT id FROM orders WHERE reference=NEW.reference);
      UPDATE orders SET status='refunded', updated_at=NEW.updated_at WHERE reference=NEW.reference;
    END`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE payment_events`)
  await db.run(sql`DROP TABLE payment_ledger`)
  await db.run(sql`DROP INDEX order_audit_history`)
}
