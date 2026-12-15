import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`knowledge_bases\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`title\` text NOT NULL,
  	\`description\` text NOT NULL,
  	\`category\` text NOT NULL,
  	\`price30\` numeric NOT NULL,
  	\`price365\` numeric NOT NULL,
  	\`creator_id\` integer NOT NULL,
  	\`sale_status\` text DEFAULT 'stopped' NOT NULL,
  	\`sale_blocked\` integer DEFAULT false NOT NULL,
  	\`restricted\` integer DEFAULT false NOT NULL,
  	\`effective_version_id\` integer,
  	\`cover\` text,
  	\`draft\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`creator_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`effective_version_id\`) REFERENCES \`product_versions\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`knowledge_bases_creator_idx\` ON \`knowledge_bases\` (\`creator_id\`);`)
  await db.run(sql`CREATE INDEX \`knowledge_bases_effective_version_idx\` ON \`knowledge_bases\` (\`effective_version_id\`);`)
  await db.run(sql`CREATE INDEX \`knowledge_bases_updated_at_idx\` ON \`knowledge_bases\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`knowledge_bases_created_at_idx\` ON \`knowledge_bases\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`product_versions\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`base_id\` integer NOT NULL,
  	\`title\` text NOT NULL,
  	\`description\` text NOT NULL,
  	\`category\` text NOT NULL,
  	\`price30\` numeric NOT NULL,
  	\`price365\` numeric NOT NULL,
  	\`status\` text DEFAULT 'pending' NOT NULL,
  	\`reason\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`base_id\`) REFERENCES \`knowledge_bases\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`product_versions_base_idx\` ON \`product_versions\` (\`base_id\`);`)
  await db.run(sql`CREATE INDEX \`product_versions_status_idx\` ON \`product_versions\` (\`status\`);`)
  await db.run(sql`CREATE INDEX \`product_versions_updated_at_idx\` ON \`product_versions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`product_versions_created_at_idx\` ON \`product_versions\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`notes\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`base_id\` integer NOT NULL,
  	\`title\` text NOT NULL,
  	\`summary\` text NOT NULL,
  	\`body\` text NOT NULL,
  	\`audience\` text NOT NULL,
  	\`status\` text DEFAULT 'draft' NOT NULL,
  	\`position\` numeric NOT NULL,
  	\`restricted\` integer DEFAULT false NOT NULL,
  	\`published_at\` text,
  	\`withdrawn_at\` text,
  	\`draft\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`base_id\`) REFERENCES \`knowledge_bases\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`notes_base_idx\` ON \`notes\` (\`base_id\`);`)
  await db.run(sql`CREATE INDEX \`notes_updated_at_idx\` ON \`notes\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`notes_created_at_idx\` ON \`notes\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`base_status_position_idx\` ON \`notes\` (\`base_id\`,\`status\`,\`position\`);`)
  await db.run(sql`CREATE TABLE \`orders\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reference\` text NOT NULL,
  	\`buyer_id\` integer NOT NULL,
  	\`base_id\` integer NOT NULL,
  	\`title\` text NOT NULL,
  	\`version_id\` integer NOT NULL,
  	\`amount\` numeric NOT NULL,
  	\`term_days\` numeric NOT NULL,
  	\`status\` text DEFAULT 'pending' NOT NULL,
  	\`provider\` text NOT NULL,
  	\`paid_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`buyer_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`base_id\`) REFERENCES \`knowledge_bases\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`version_id\`) REFERENCES \`product_versions\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`orders_reference_idx\` ON \`orders\` (\`reference\`);`)
  await db.run(sql`CREATE INDEX \`orders_buyer_idx\` ON \`orders\` (\`buyer_id\`);`)
  await db.run(sql`CREATE INDEX \`orders_base_idx\` ON \`orders\` (\`base_id\`);`)
  await db.run(sql`CREATE INDEX \`orders_version_idx\` ON \`orders\` (\`version_id\`);`)
  await db.run(sql`CREATE INDEX \`orders_updated_at_idx\` ON \`orders\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`orders_created_at_idx\` ON \`orders\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`grants\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`buyer_id\` integer NOT NULL,
  	\`base_id\` integer NOT NULL,
  	\`order_id\` integer NOT NULL,
  	\`starts_at\` text NOT NULL,
  	\`ends_at\` text NOT NULL,
  	\`revoked_at\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`buyer_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`base_id\`) REFERENCES \`knowledge_bases\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`order_id\`) REFERENCES \`orders\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`grants_buyer_idx\` ON \`grants\` (\`buyer_id\`);`)
  await db.run(sql`CREATE INDEX \`grants_base_idx\` ON \`grants\` (\`base_id\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`grants_order_idx\` ON \`grants\` (\`order_id\`);`)
  await db.run(sql`CREATE INDEX \`grants_updated_at_idx\` ON \`grants\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`grants_created_at_idx\` ON \`grants\` (\`created_at\`);`)
  await db.run(sql`CREATE INDEX \`buyer_base_endsAt_idx\` ON \`grants\` (\`buyer_id\`,\`base_id\`,\`ends_at\`);`)
  await db.run(sql`CREATE TABLE \`reading_history\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`reader_id\` integer NOT NULL,
  	\`base_id\` integer NOT NULL,
  	\`note_id\` integer NOT NULL,
  	\`opened_at\` text NOT NULL,
  	\`key\` text NOT NULL,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`reader_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`base_id\`) REFERENCES \`knowledge_bases\`(\`id\`) ON UPDATE no action ON DELETE set null,
  	FOREIGN KEY (\`note_id\`) REFERENCES \`notes\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`reading_history_reader_idx\` ON \`reading_history\` (\`reader_id\`);`)
  await db.run(sql`CREATE INDEX \`reading_history_base_idx\` ON \`reading_history\` (\`base_id\`);`)
  await db.run(sql`CREATE INDEX \`reading_history_note_idx\` ON \`reading_history\` (\`note_id\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`reading_history_key_idx\` ON \`reading_history\` (\`key\`);`)
  await db.run(sql`CREATE INDEX \`reading_history_updated_at_idx\` ON \`reading_history\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`reading_history_created_at_idx\` ON \`reading_history\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`audit_events\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`actor_id\` integer NOT NULL,
  	\`action\` text NOT NULL,
  	\`target\` text NOT NULL,
  	\`reason\` text,
  	\`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	\`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  	FOREIGN KEY (\`actor_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`audit_events_actor_idx\` ON \`audit_events\` (\`actor_id\`);`)
  await db.run(sql`CREATE INDEX \`audit_events_updated_at_idx\` ON \`audit_events\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`audit_events_created_at_idx\` ON \`audit_events\` (\`created_at\`);`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`role\` text DEFAULT 'reader' NOT NULL;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`phone\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`username\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`display_name\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`bio\` text;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`disabled\` integer DEFAULT false NOT NULL;`)
  await db.run(sql`ALTER TABLE \`users\` ADD \`creator_requested\` integer DEFAULT false NOT NULL;`)
  await db.run(sql`CREATE UNIQUE INDEX \`users_phone_idx\` ON \`users\` (\`phone\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`users_username_idx\` ON \`users\` (\`username\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`knowledge_bases_id\` integer REFERENCES knowledge_bases(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`product_versions_id\` integer REFERENCES product_versions(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`notes_id\` integer REFERENCES notes(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`orders_id\` integer REFERENCES orders(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`grants_id\` integer REFERENCES grants(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`reading_history_id\` integer REFERENCES reading_history(id);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`audit_events_id\` integer REFERENCES audit_events(id);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_knowledge_bases_id_idx\` ON \`payload_locked_documents_rels\` (\`knowledge_bases_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_product_versions_id_idx\` ON \`payload_locked_documents_rels\` (\`product_versions_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_notes_id_idx\` ON \`payload_locked_documents_rels\` (\`notes_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_orders_id_idx\` ON \`payload_locked_documents_rels\` (\`orders_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_grants_id_idx\` ON \`payload_locked_documents_rels\` (\`grants_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_reading_history_id_idx\` ON \`payload_locked_documents_rels\` (\`reading_history_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_audit_events_id_idx\` ON \`payload_locked_documents_rels\` (\`audit_events_id\`);`)

  // Payload's schema does not express partial indexes or immutable snapshots.
  await db.run(sql`CREATE UNIQUE INDEX product_versions_pending_idx ON product_versions (base_id)
    WHERE status = 'pending'`)
  await db.run(sql`CREATE TRIGGER product_versions_snapshot BEFORE UPDATE ON product_versions
    WHEN NEW.id IS NOT OLD.id OR NEW.base_id IS NOT OLD.base_id OR NEW.title IS NOT OLD.title
      OR NEW.description IS NOT OLD.description OR NEW.category IS NOT OLD.category
      OR NEW.price30 IS NOT OLD.price30 OR NEW.price365 IS NOT OLD.price365
    BEGIN SELECT RAISE(ABORT, 'Immutable product version'); END`)
  await db.run(sql`CREATE TRIGGER orders_snapshot BEFORE UPDATE ON orders
    WHEN NEW.id IS NOT OLD.id OR NEW.reference IS NOT OLD.reference OR NEW.buyer_id IS NOT OLD.buyer_id
      OR NEW.base_id IS NOT OLD.base_id OR NEW.title IS NOT OLD.title OR NEW.version_id IS NOT OLD.version_id
      OR NEW.amount IS NOT OLD.amount OR NEW.term_days IS NOT OLD.term_days OR NEW.provider IS NOT OLD.provider
    BEGIN SELECT RAISE(ABORT, 'Immutable order snapshot'); END`)
  await db.run(sql`CREATE TRIGGER grants_snapshot BEFORE UPDATE ON grants
    WHEN NEW.id IS NOT OLD.id OR NEW.buyer_id IS NOT OLD.buyer_id OR NEW.base_id IS NOT OLD.base_id
      OR NEW.order_id IS NOT OLD.order_id OR NEW.starts_at IS NOT OLD.starts_at OR NEW.ends_at IS NOT OLD.ends_at
      OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NOT OLD.revoked_at)
    BEGIN SELECT RAISE(ABORT, 'Immutable grant'); END`)
  await db.run(sql`CREATE TRIGGER audit_events_no_update BEFORE UPDATE ON audit_events
    BEGIN SELECT RAISE(ABORT, 'Immutable audit event'); END`)
  await db.run(sql`CREATE TRIGGER audit_events_no_delete BEFORE DELETE ON audit_events
    BEGIN SELECT RAISE(ABORT, 'Immutable audit event'); END`)
  await db.run(sql`CREATE TRIGGER product_versions_no_delete BEFORE DELETE ON product_versions
    BEGIN SELECT RAISE(ABORT, 'Immutable product version'); END`)
  await db.run(sql`CREATE TRIGGER orders_no_delete BEFORE DELETE ON orders
    BEGIN SELECT RAISE(ABORT, 'Immutable order'); END`)
  await db.run(sql`CREATE TRIGGER grants_no_delete BEFORE DELETE ON grants
    BEGIN SELECT RAISE(ABORT, 'Immutable grant'); END`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // D1 enforces foreign keys. Remove the relation columns before their targets.
  await db.run(sql`CREATE TABLE \`__new_payload_locked_documents_rels\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`order\` integer,
  	\`parent_id\` integer NOT NULL,
  	\`path\` text NOT NULL,
  	\`users_id\` integer,
  	\`media_id\` integer,
  	FOREIGN KEY (\`parent_id\`) REFERENCES \`payload_locked_documents\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`users_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
  	FOREIGN KEY (\`media_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`INSERT INTO \`__new_payload_locked_documents_rels\`("id", "order", "parent_id", "path", "users_id", "media_id") SELECT "id", "order", "parent_id", "path", "users_id", "media_id" FROM \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`payload_locked_documents_rels\`;`)
  await db.run(sql`ALTER TABLE \`__new_payload_locked_documents_rels\` RENAME TO \`payload_locked_documents_rels\`;`)
  await db.run(sql`DROP TABLE \`reading_history\`;`)
  await db.run(sql`DROP TABLE \`grants\`;`)
  await db.run(sql`DROP TABLE \`orders\`;`)
  await db.run(sql`DROP TABLE \`notes\`;`)
  await db.run(sql`DROP TABLE \`product_versions\`;`)
  await db.run(sql`DROP TABLE \`knowledge_bases\`;`)
  await db.run(sql`DROP TABLE \`audit_events\`;`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_order_idx\` ON \`payload_locked_documents_rels\` (\`order\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_parent_idx\` ON \`payload_locked_documents_rels\` (\`parent_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_path_idx\` ON \`payload_locked_documents_rels\` (\`path\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_users_id_idx\` ON \`payload_locked_documents_rels\` (\`users_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_media_id_idx\` ON \`payload_locked_documents_rels\` (\`media_id\`);`)
  await db.run(sql`DROP INDEX \`users_phone_idx\`;`)
  await db.run(sql`DROP INDEX \`users_username_idx\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`role\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`phone\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`username\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`display_name\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`bio\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`disabled\`;`)
  await db.run(sql`ALTER TABLE \`users\` DROP COLUMN \`creator_requested\`;`)
}
