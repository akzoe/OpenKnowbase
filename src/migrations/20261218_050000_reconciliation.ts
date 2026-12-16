import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-d1-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE reconciliation_runs ADD COLUMN provider TEXT NOT NULL
    DEFAULT 'stripe' CHECK(provider IN ('stripe','airwallex'))`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  if (await db.get(sql`SELECT id FROM reconciliation_runs WHERE provider='airwallex' LIMIT 1`)) {
    throw new Error('已有空中云汇对账记录，不能移除渠道标签')
  }
  await db.run(sql`ALTER TABLE reconciliation_runs DROP COLUMN provider`)
}
