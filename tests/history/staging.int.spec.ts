import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { runInNewContext } from 'node:vm'
import * as fc from 'fast-check'
import { expect, it, vi } from 'vitest'
import { migrations } from '../../src/migrations'

vi.mock('@payloadcms/db-d1-sqlite', () => ({
  sql: (parts: TemplateStringsArray) => parts.join(''),
}))

// Never import the CLI or give its code a real database, filesystem or process.
const path = '93cf76b435f2148d383e9953496516e2ce175603:scripts/staging-init.mjs'
const source = execFileSync('git', ['--no-replace-objects', 'show', path], { encoding: 'utf8' })
const body = source.match(/^const empty = [\s\S]+?(?=^async function main\()/m)?.[0]
if (!body) throw new Error('Missing historical initializer')
type Target = { allowed: (sql: string) => unknown; batch: (statements: string[]) => void }
const {
  initializeFixtures,
  importFixtures,
}: {
  initializeFixtures: (db: Target, save: () => void) => Promise<void>
  importFixtures: (run: (...args: string[]) => string, file: string) => void
} = runInNewContext(body.replace(/^export /gm, '') + '\n({initializeFixtures, importFixtures})', {
  // These transaction tests never use credentials. Skip password stretching.
  pbkdf2Sync: () => randomBytes(32),
  randomBytes,
})

// Run the actual transport choice up to the first read. A remote binding may stay
// pending forever. The bounded CLI must reach the read without waiting on it.
const preflightSource = source
const main = preflightSource.match(/^async function main\(\) \{[\s\S]+?^\}/m)?.[0]
async function checkPreflight(id: number) {
  if (!main) throw new Error('Missing historical preflight')
  const uuid = String(id)
  const read = new Error('reached preflight')
  const probe: Promise<unknown> = runInNewContext(
    main.replaceAll('import.meta.url', '"file:///stub"') + '\nmain()',
    {
      process: {
        argv: ['', '', 'stub', 'initialize-empty-staging'],
        env: { OKB_STAGING_D1_ID: uuid },
      },
      checkStaging: () => 'stub',
      resolve: () => 'stub',
      URL,
      fileURLToPath: () => 'stub',
      getPlatformProxy: () => new Promise(() => {}),
      execFileSync(_cli: string, args: string[], options: { timeout?: number }) {
        if (args[1] === 'info') return JSON.stringify({ name: 'openknowbase-staging', uuid })
        if (
          args[1] === 'execute' &&
          args.includes('--command') &&
          options.timeout &&
          options.timeout > 0 &&
          options.timeout <= 120000
        )
          throw read
        throw new Error('Unexpected or unbounded preflight')
      },
      initializeFixtures: (db: Target) => db.allowed('SELECT 1'),
    },
  )
  const outcome = await Promise.race([
    probe.catch((error) => error),
    new Promise((resolve) => setImmediate(() => resolve('blocked on remote binding'))),
  ])
  expect(outcome, 'staging preflight must reach a bounded D1 read').toBe(read)
}

const latest = '20261218_050000_reconciliation'

it('[L19] stale preflight, competing writes and interrupted batches never leave a partial import', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 5, max: 1_000_000 }),
      fc.constantFrom('users', 'migration', 'notes', 'audit_events', 'clean'),
      async (id, change) => {
        await checkPreflight(id)
        const db = new DatabaseSync(':memory:')
        try {
          for (const migration of migrations) {
            await migration.up({
              db: { run: (sql: string) => db.exec(sql) },
            } as unknown as Parameters<typeof migration.up>[0])
            if (migration.name === latest) break
          }
          const target: Target = {
            allowed: (sql) => db.prepare(sql).get()?.allowed,
            batch(statements) {
              db.exec('BEGIN')
              try {
                for (const sql of statements) db.exec(sql)
                db.exec('COMMIT')
              } catch (error) {
                db.exec('ROLLBACK')
                throw error
              }
            },
          }
          const migrate = db.prepare('INSERT INTO payload_migrations(name,batch) VALUES(?,1)')
          migrate.run('wrong-' + id)
          const save = vi.fn()
          await expect(initializeFixtures(target, save)).rejects.toThrow('已迁移的空库')
          expect(save).not.toHaveBeenCalled()
          migrate.run(latest)
          if (change === 'clean') {
            await initializeFixtures(target, save)
            await expect(initializeFixtures(target, save)).rejects.toThrow('已迁移的空库')
            expect(save).toHaveBeenCalledOnce()
            expect(db.prepare('SELECT count(*) AS n FROM users').get()?.n).toBe(4)
            expect(
              db
                .prepare(
                  "SELECT count(*) AS n FROM audit_events WHERE action='staging.initialize' AND target='base:1'",
                )
                .get()?.n,
            ).toBe(1)
            return
          }
          const insert = db.prepare('INSERT INTO users(id,email) VALUES (?,?)')
          const compete = () => {
            if (change === 'users') insert.run(id, `reader-${id}@example.test`)
            else if (change === 'migration') migrate.run('new-' + id)
            else
              db.exec(
                `CREATE TRIGGER stop BEFORE INSERT ON ${change} BEGIN SELECT RAISE(ABORT,'stop'); END`,
              )
          }
          const refusal = change === 'users' || change === 'migration' ? /NOT NULL/ : /stop/
          await expect(initializeFixtures(target, compete)).rejects.toThrow(refusal)
          expect(db.prepare('SELECT id FROM users').all()).toEqual(
            change === 'users' ? [{ id }] : [],
          )
          for (const table of [
            'creator_terms',
            'knowledge_bases',
            'product_versions',
            'notes',
            'audit_events',
          ]) {
            expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n).toBe(0)
          }
        } finally {
          db.close()
        }
      },
    ),
    {
      numRuns: 24,
      examples: [
        [99, 'users'],
        [8, 'migration'],
        [9, 'notes'],
        [10, 'audit_events'],
        [5, 'clean'],
      ],
    },
  )
}, 30000)

it('[L20] noisy import output cannot replace a separate, unique audit receipt', async () => {
  await fc.assert(
    fc.property(fc.string(), fc.integer({ min: 0, max: 5 }), (noise, receipts) => {
      const db = new DatabaseSync(':memory:')
      try {
        db.exec(`CREATE TABLE audit_events(action, target);
        INSERT INTO audit_events VALUES ('staging.initialize','base:2'),('other','base:1')`)
        const run = vi.fn((...args: string[]) => {
          if (args.includes('--file')) {
            for (let i = 0; i < receipts; i++) {
              db.exec("INSERT INTO audit_events VALUES ('staging.initialize','base:1')")
            }
            return noise + '\n[{"success":true}]'
          }
          return JSON.stringify([{ results: db.prepare(args.at(-1)!).all() }])
        })
        const invoke = () => importFixtures(run, 'fixtures.sql')
        if (receipts === 1) invoke()
        else expect(invoke).toThrow('缺少唯一')
        expect(run).toHaveBeenCalledTimes(2)
        expect(run.mock.calls[0]).toContain('--file')
        expect(run.mock.calls[1]).toContain('--command')
      } finally {
        db.close()
      }
    }),
    {
      // Keep the successful import with one receipt intact when replaying noisy stdout.
      endOnFailure: true,
      examples: [
        ['├ Checking if file needs uploading', 1],
        ['', 0],
        ['done', 2],
      ],
    },
  )
})
