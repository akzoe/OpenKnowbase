import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

async function dropChannelTriggers(db: MigrateUpArgs['db']) {
  await db.run(sql`DROP TRIGGER apply_confirmed_refund`)
  await db.run(sql`DROP TRIGGER stop_payment_retry`)
  await db.run(sql`DROP TRIGGER capture_order_share`)
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await dropChannelTriggers(db)
  await db.run(sql`UPDATE payment_ledger SET retry_at=NULL,refund_busy_until=NULL,
    issue=COALESCE(issue,'旧渠道未完成交易，请在原商户核实。')
    WHERE reference IN (SELECT reference FROM orders WHERE provider='stripe')
      AND (retry_at IS NOT NULL OR refund_busy_until IS NOT NULL OR refund_status IN ('requested','processing','failed'))`)
  await db.run(sql`CREATE TRIGGER apply_confirmed_refund AFTER UPDATE OF refund_status ON payment_ledger
    WHEN NEW.refund_status = 'succeeded' AND OLD.refund_status IS NOT 'succeeded'
    BEGIN
      SELECT CASE WHEN OLD.refund_status NOT IN ('processing','failed') OR OLD.refund_status IS NULL OR NOT EXISTS (
        SELECT 1 FROM orders o JOIN grants g ON g.order_id=o.id AND g.buyer_id=o.buyer_id AND g.base_id=o.base_id
        WHERE o.reference=NEW.reference AND o.status='paid' AND g.revoked_at IS NULL
          AND (o.provider='sandbox' OR (o.provider='airwallex' AND NEW.refund_id IS NOT NULL AND NEW.payment_intent IS NOT NULL))
      ) THEN RAISE(ABORT, 'Invalid refund transition') END;
      UPDATE grants SET revoked_at=NEW.updated_at, updated_at=NEW.updated_at
        WHERE order_id=(SELECT id FROM orders WHERE reference=NEW.reference);
      UPDATE orders SET status='refunded', updated_at=NEW.updated_at WHERE reference=NEW.reference;
    END`)
  await db.run(sql`CREATE TRIGGER stop_payment_retry AFTER UPDATE OF status ON orders
    WHEN OLD.status='pending' AND NEW.status IN ('paid','cancelled') AND NEW.provider='airwallex'
    BEGIN
      UPDATE payment_ledger SET retry_at=NULL, issue=NULL WHERE reference=NEW.reference;
    END`)
  await db.run(sql`CREATE TRIGGER capture_order_share AFTER INSERT ON orders
    WHEN NEW.provider IN ('airwallex','sandbox') AND NEW.status='pending' BEGIN
      INSERT INTO order_shares(order_id,creator_id,terms_id,share_bps,creator_amount)
        SELECT NEW.id,creator_id,terms_id,bps,(NEW.amount*bps+5000)/10000 FROM (
          SELECT b.creator_id,t.id AS terms_id,COALESCE(t.share_bps,CASE WHEN NEW.provider='sandbox' THEN 8000 END) AS bps
          FROM knowledge_bases b LEFT JOIN creator_terms t ON t.id=(SELECT MAX(id) FROM creator_terms WHERE creator_id=b.creator_id)
          WHERE b.id=NEW.base_id
        );
      SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM order_shares WHERE order_id=NEW.id)
        THEN RAISE(ABORT,'Missing creator terms') END;
    END`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await dropChannelTriggers(db)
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
  await db.run(sql`CREATE TRIGGER stop_payment_retry AFTER UPDATE OF status ON orders
    WHEN OLD.status='pending' AND NEW.status IN ('paid','cancelled') AND NEW.provider='stripe'
    BEGIN
      UPDATE payment_ledger SET retry_at=NULL, issue=NULL WHERE reference=NEW.reference;
    END`)
  await db.run(sql`CREATE TRIGGER capture_order_share AFTER INSERT ON orders
    WHEN NEW.provider IN ('stripe','sandbox') AND NEW.status='pending' BEGIN
      INSERT INTO order_shares(order_id,creator_id,terms_id,share_bps,creator_amount)
        SELECT NEW.id,creator_id,terms_id,bps,(NEW.amount*bps+5000)/10000 FROM (
          SELECT b.creator_id,t.id AS terms_id,COALESCE(t.share_bps,CASE WHEN NEW.provider='sandbox' THEN 8000 END) AS bps
          FROM knowledge_bases b LEFT JOIN creator_terms t ON t.id=(SELECT MAX(id) FROM creator_terms WHERE creator_id=b.creator_id)
          WHERE b.id=NEW.base_id
        );
      SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM order_shares WHERE order_id=NEW.id)
        THEN RAISE(ABORT,'Missing creator terms') END;
    END`)
}
