import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE creator_terms (
    id INTEGER PRIMARY KEY, creator_id INTEGER NOT NULL REFERENCES users(id),
    actor_id INTEGER NOT NULL REFERENCES users(id), share_bps INTEGER NOT NULL
      CHECK (typeof(share_bps)='integer' AND share_bps BETWEEN 0 AND 10000),
    reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`)
  await db.run(sql`CREATE INDEX creator_terms_latest ON creator_terms(creator_id,id)`)
  await db.run(sql`CREATE TABLE order_shares (
    order_id INTEGER PRIMARY KEY REFERENCES orders(id), creator_id INTEGER NOT NULL REFERENCES users(id),
    terms_id INTEGER REFERENCES creator_terms(id), share_bps INTEGER NOT NULL CHECK(share_bps BETWEEN 0 AND 10000),
    creator_amount INTEGER NOT NULL CHECK(typeof(creator_amount)='integer' AND creator_amount>=0)
  )`)
  await db.run(sql`CREATE TABLE revenue_entries (
    id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES order_shares(order_id),
    kind TEXT NOT NULL CHECK(kind IN ('sale','refund')), gross INTEGER NOT NULL,
    creator_amount INTEGER NOT NULL, platform_amount INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    CHECK(gross=creator_amount+platform_amount), UNIQUE(order_id,kind)
  )`)
  await db.run(sql`CREATE INDEX order_shares_creator ON order_shares(creator_id,order_id)`)
  await db.run(sql`CREATE TABLE creator_settlements (
    id INTEGER PRIMARY KEY, creator_id INTEGER NOT NULL REFERENCES users(id), actor_id INTEGER NOT NULL REFERENCES users(id),
    through_entry INTEGER NOT NULL UNIQUE REFERENCES revenue_entries(id), receipt TEXT NOT NULL UNIQUE,
    amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount>0),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`)
  await db.run(sql`CREATE INDEX settlements_creator ON creator_settlements(creator_id,id)`)
  await db.run(sql`CREATE TRIGGER creator_terms_record AFTER INSERT ON creator_terms BEGIN
    INSERT INTO audit_events(actor_id,action,target,reason) VALUES(NEW.actor_id,'creator.terms','user:' || NEW.creator_id,
      json_array(NEW.id,NEW.share_bps,NEW.reason));
  END`)
  await db.run(sql`CREATE TRIGGER creator_settlement_record AFTER INSERT ON creator_settlements BEGIN
    INSERT INTO audit_events(actor_id,action,target,reason) VALUES(NEW.actor_id,'creator.settlement','user:' || NEW.creator_id,
      json_array(NEW.id,NEW.through_entry,NEW.amount));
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
  await db.run(sql`CREATE TRIGGER revenue_on_payment AFTER UPDATE OF status ON orders
    WHEN OLD.status='pending' AND NEW.status='paid' BEGIN
      INSERT INTO revenue_entries(order_id,kind,gross,creator_amount,platform_amount)
        SELECT NEW.id,'sale',NEW.amount,creator_amount,NEW.amount-creator_amount
        FROM order_shares WHERE order_id=NEW.id;
    END`)
  await db.run(sql`CREATE TRIGGER revenue_on_refund AFTER UPDATE OF status ON orders
    WHEN OLD.status='paid' AND NEW.status='refunded' BEGIN
      INSERT INTO revenue_entries(order_id,kind,gross,creator_amount,platform_amount)
        SELECT order_id,'refund',-gross,-creator_amount,-platform_amount FROM revenue_entries
        WHERE order_id=NEW.id AND kind='sale';
    END`)
  await db.run(sql`CREATE TRIGGER creator_terms_no_update BEFORE UPDATE ON creator_terms BEGIN SELECT RAISE(ABORT,'Immutable terms'); END`)
  await db.run(sql`CREATE TRIGGER creator_terms_no_delete BEFORE DELETE ON creator_terms BEGIN SELECT RAISE(ABORT,'Immutable terms'); END`)
  await db.run(sql`CREATE TRIGGER order_shares_no_update BEFORE UPDATE ON order_shares BEGIN SELECT RAISE(ABORT,'Immutable share'); END`)
  await db.run(sql`CREATE TRIGGER order_shares_no_delete BEFORE DELETE ON order_shares BEGIN SELECT RAISE(ABORT,'Immutable share'); END`)
  await db.run(sql`CREATE TRIGGER revenue_no_update BEFORE UPDATE ON revenue_entries BEGIN SELECT RAISE(ABORT,'Immutable revenue'); END`)
  await db.run(sql`CREATE TRIGGER revenue_no_delete BEFORE DELETE ON revenue_entries BEGIN SELECT RAISE(ABORT,'Immutable revenue'); END`)
  await db.run(sql`CREATE TRIGGER settlements_no_update BEFORE UPDATE ON creator_settlements BEGIN SELECT RAISE(ABORT,'Immutable settlement'); END`)
  await db.run(sql`CREATE TRIGGER settlements_no_delete BEFORE DELETE ON creator_settlements BEGIN SELECT RAISE(ABORT,'Immutable settlement'); END`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TRIGGER revenue_on_refund`)
  await db.run(sql`DROP TRIGGER revenue_on_payment`)
  await db.run(sql`DROP TRIGGER capture_order_share`)
  await db.run(sql`DROP TABLE creator_settlements`)
  await db.run(sql`DROP TABLE revenue_entries`)
  await db.run(sql`DROP TABLE order_shares`)
  await db.run(sql`DROP TABLE creator_terms`)
}
