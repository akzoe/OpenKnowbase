import { createHash, randomUUID } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { experimental_readRawConfig } from 'wrangler'
import { checkStaging, generateStaging, stagingConfig } from '../../scripts/ops-staging.mjs'
import { businessReport, businessSql, gate, ready, reconcile, verifyEvidence } from '../../scripts/ops-release.mjs'
import { manifest } from '../../scripts/ops-recovery.mjs'
import { migrations } from '@/migrations'

vi.mock('@payloadcms/db-d1-sqlite', () => ({ sql: (parts: TemplateStringsArray) => parts.join('') }))

const directories: string[] = []
function temporary() {
  mkdirSync('tmp', { recursive: true })
  const dir = mkdtempSync('tmp/ops-test-')
  directories.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const env = { OKB_ENV: 'staging', OKB_STAGING_D1_ID: randomUUID(), OKB_STAGING_SUBDOMAIN: 'example' }
const { rawConfig: prod } = experimental_readRawConfig({ config: 'wrangler.jsonc' })
const original = prod.d1_databases![0].database_id

describe('Cloudflare operations', () => {
  it('checks runtime and migration bindings using Wrangler and rejects production drift', () => {
    const dir = generateStaging(env)
    directories.push(dir)
    expect(checkStaging(dir, env)).toBe('https://openknowbase-staging.example.workers.dev')
    const file = join(dir, 'wrangler.jsonc')
    const config = JSON.parse(readFileSync(file, 'utf8'))
    expect(config.name).not.toBe(prod.name)
    for (const target of [config, config.env.migrations]) {
      expect(target.vars.OKB_ENV).toBe('staging')
      expect(target.d1_databases[0].database_id).toBe(env.OKB_STAGING_D1_ID)
      expect(target.r2_buckets[0].bucket_name).not.toBe(prod.r2_buckets![0].bucket_name)
    }
    for (const change of [
      { name: prod.name }, { r2_buckets: prod.r2_buckets }, { d1_databases: prod.d1_databases },
      { env: prod.env }, { vars: { OKB_ENV: 'production' } }, { routes: ['example.com/*'] },
    ]) {
      writeFileSync(file, JSON.stringify({ ...config, ...change }, null, 2) + '\n')
      expect(() => checkStaging(dir, env)).toThrow()
    }
    writeFileSync(file, JSON.stringify(config, null, 2) + '\n')
    writeFileSync(join(dir, 'wrangler.toml'), '')
    expect(() => checkStaging(dir, env)).toThrow()
  })

  it('serves staging directly and preserves the application login redirect', () => {
    const dir = temporary()
    const { main, vars } = stagingConfig(env)
    mkdirSync(join(dir, 'scripts'))
    mkdirSync(join(dir, '.open-next'))
    writeFileSync(join(dir, main), readFileSync(main))
    writeFileSync(join(dir, '.open-next/worker.js'), `
      export default {
        fetch(request) {
          return new URL(request.url).pathname === '/'
            ? new Response('home')
            : Response.redirect(new URL('/login', request.url))
        }
      }
    `)
    execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict'
      import worker from './${main}'
      const env = ${JSON.stringify(vars)}
      const get = path => worker.fetch(new Request(env.OKB_SITE_URL + path), env)
      const home = await get('/')
      assert.equal(home.status, 200)
      assert.equal(home.headers.has('www-authenticate'), false)
      assert.equal(home.headers.get('x-robots-tag'), 'noindex, nofollow')
      const admin = await get('/admin/orders')
      assert.equal(admin.status, 302)
      assert.equal(admin.headers.get('location'), env.OKB_SITE_URL + '/login')
    `], { cwd: dir })
  })

  it('requires an isolated staging database and origin', () => {
    for (const change of [
      { OKB_STAGING_D1_ID: original }, { OKB_STAGING_D1_ID: original?.toUpperCase() },
      { OKB_STAGING_D1_ID: '' }, { OKB_STAGING_SUBDOMAIN: 'host.test/path' },
      { OKB_ENV: 'production' }, { OKB_LOCAL: '1' }, { OKB_SANDBOX: '1' }, { CLOUDFLARE_ENV: 'migrations' },
      { OKB_REMOTE_MIGRATE: '1' }, { CLOUDFLARE_ACCOUNT_ID: 'other-account' },
    ]) expect(() => stagingConfig({ ...env, ...change })).toThrow()
  })

  it('rejects stale, unapproved, switched or split deployments and tampered evidence', () => {
    const dir = temporary()
    const data = 'run-123'
    const digest = createHash('sha256').update(data).digest('hex')
    const record = {
      format: 1, commit: 'b'.repeat(40), staging: randomUUID(), rollback: randomUUID(),
      checkedAt: new Date().toISOString(), approval: 'change-42', migrationBackwardCompatible: true,
      alertsClear: true, ci: digest, worker: digest, stagingSmoke: digest, backupManifest: digest, restoreDrill: digest,
    }
    const state = (version_id: string) => ({ versions: [{ version_id, percentage: 100 }] })
    const current = state(record.rollback)
    const stage = state(record.staging)
    expect(gate(record, stage, current, record.commit)).toMatchObject({ ok: true, rollback: record.rollback })
    expect(() => gate(record, stage, current, record.commit, Date.now() + 3601000)).toThrow()
    expect(() => gate(record, stage, current, 'c'.repeat(40))).toThrow()
    expect(() => gate(record, current, stage, record.commit)).toThrow()
    expect(() => gate(record, stage, { versions: [...current.versions, ...stage.versions] }, record.commit)).toThrow()
    for (const change of [{ approval: '' }, { worker: null }, { alertsClear: false }, { migrationBackwardCompatible: false }]) {
      expect(() => gate({ ...record, ...change }, stage, current, record.commit)).toThrow()
    }
    expect(() => verifyEvidence(dir, record)).toThrow()
    for (const name of ['ci', 'worker']) writeFileSync(join(dir, name), data)
    const backup = { format: 1, d1Bytes: 1, d1Sha256: digest, inventorySha256: digest, objects: 2 }
    const smoke = { commit: record.commit, version: record.staging, ready: true, purchase: true, refund: true, revoked: true, media: true }
    const save = (name: 'stagingSmoke' | 'backupManifest' | 'restoreDrill', value: object) => {
      const json = JSON.stringify(value)
      writeFileSync(join(dir, name), json)
      record[name] = createHash('sha256').update(json).digest('hex')
    }
    save('backupManifest', backup)
    save('restoreDrill', { ...backup, ok: true, local: true, refundRevoked: true })
    save('stagingSmoke', { ...smoke, revoked: false })
    expect(() => verifyEvidence(dir, record)).toThrow()
    save('stagingSmoke', smoke)
    verifyEvidence(dir, record)
    writeFileSync(join(dir, 'worker'), 'changed')
    expect(() => verifyEvidence(dir, record)).toThrow()
  })

  it('requires HTTP 200 with ready JSON and rejects redirects and plain HTTP', async () => {
    const site = 'https://example.test'
    const request = vi.fn(async () => Response.json({ status: 'ready' }))
    expect((await ready(site, request)).ok).toBe(true)
    expect(request).toHaveBeenCalledWith(new URL('/api/health/ready', site), expect.objectContaining({ redirect: 'error' }))
    request.mockResolvedValueOnce(Response.json({ status: 'not_ready' }))
    expect((await ready(site, request)).ok).toBe(false)
    request.mockResolvedValueOnce(Response.json({ status: 'ready' }, { status: 503 }))
    expect((await ready(site, request)).ok).toBe(false)
    await expect(ready('http://example.test', request)).rejects.toThrow()
    request.mockRejectedValueOnce(new Error('timeout'))
    await expect(ready(site, request)).rejects.toThrow()
  })

  it('runs one reconciliation batch and reports manual reviews without forwarding credentials', async () => {
    const result = { processed: 3, resolved: 1, deferred: 1, manual: 1 }
    const request = vi.fn(async () => Response.json(result))
    const env = { OKB_SITE_URL: 'https://example.test', OKB_ENV: 'staging', OKB_RECONCILE_SECRET: randomUUID() }
    await expect(reconcile({ ...env, OKB_SITE_URL: 'http://example.test' }, request)).rejects.toThrow()
    await expect(reconcile({ ...env, OKB_RECONCILE_SECRET: '' }, request)).rejects.toThrow()
    expect(request).not.toHaveBeenCalled()
    expect(await reconcile(env, request)).toEqual({ ok: false, ...result })
    expect(request).toHaveBeenCalledWith(new URL('/api/internal/payments/reconcile', env.OKB_SITE_URL),
      expect.objectContaining({ method: 'POST', redirect: 'error' }))
    request.mockResolvedValueOnce(Response.json({ ...result, manual: 0 }))
    await expect(reconcile(env, request)).rejects.toThrow()
    request.mockResolvedValueOnce(new Response(null, { status: 503 }))
    await expect(reconcile(env, request)).rejects.toThrow()
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('requires release evidence before either deployment step or the upload helper', () => {
    const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts
    for (const name of ['deploy:app', 'deploy:database']) {
      expect(scripts[name]).toMatch(/^node scripts\/ops-release\.mjs production && /)
    }
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: 'test', PATH: process.env.PATH, PAYLOAD_SECRET: randomUUID(),
      OKB_ENV: 'production', OKB_SITE_URL: 'https://example.test',
    }
    const run = spawnSync(process.execPath, ['scripts/ops-release.mjs', 'production'], { env })
    expect(run.status).toBe(2)
    const helper = spawnSync('bash', ['scripts/release-cloudflare.sh'], { env })
    expect(helper.status).toBe(2)
  })

  it('alerts on missing grants, stale retries, unresolved payments and statement differences with the real schema', async () => {
    const db = new DatabaseSync(':memory:')
    try {
      for (const migration of migrations) {
        await migration.up({ db: { run: (sql: string) => db.exec(sql) } } as unknown as Parameters<typeof migration.up>[0])
      }
      const snapshot = () => [{ success: true, results: db.prepare(businessSql).all() }]
      expect(businessReport(snapshot()).ok).toBe(true)
      db.exec(`INSERT INTO users(id,email,role) VALUES (1,'reader@example.test','reader'),(2,'creator@example.test','creator');
        INSERT INTO knowledge_bases(id,title,description,category,price30,price365,creator_id,sale_status)
          VALUES (7,'测试','试读','阅读',990,8800,2,'active');
        INSERT INTO product_versions(id,base_id,title,description,category,price30,price365,status)
          VALUES (11,7,'测试','试读','阅读',990,8800,'approved');
        INSERT INTO orders(id,reference,buyer_id,base_id,version_id,title,term_days,amount,status,provider)
          VALUES (1,'sample',1,7,11,'测试',30,990,'paid','airwallex');
        INSERT INTO payment_ledger(reference,issue,retry_at,refund_status,reviewed_at)
          VALUES ('sample','private details',0,'processing','2025-01-01');
        INSERT INTO reconciliation_runs(id,day,mode,actor_id,pages,summary) VALUES ('r','2025-01-01','test',2,1,'{}');
        INSERT INTO reconciliation_items(run_id,difference,snapshot) VALUES ('r',1,'{}');`)
      expect(businessReport(snapshot())).toEqual({
        ok: false, counts: { grant_mismatch: 1, revenue_mismatch: 1, payment_issue: 1, overdue: 1, stalled_retry: 1, unreviewed: 1 },
      })
      const run = (input: string) => spawnSync(process.execPath, ['scripts/ops-release.mjs', 'business'], { input, encoding: 'utf8' })
      expect(run(JSON.stringify(snapshot())).status).toBe(1)
      const invalid = run('invalid private details')
      expect(invalid.status).toBe(2)
      expect(invalid.stderr).not.toContain('private details')
      expect(() => businessReport([{ success: true, results: [{}] }])).toThrow()
    } finally {
      db.close()
    }
  })

  it('verifies object inventories, HTTP metadata and SQL digests before recovery', async () => {
    const file = join(temporary(), 'd1.sql')
    writeFileSync(file, 'SELECT 1;')
    const avatar = { Path: 'avatars/1', Size: 1, MimeType: 'image/png', Metadata: { role: 'reader' } }
    const source = [avatar, { ...avatar, Path: 'more' }]
    const expected = await manifest(file, source, [...source].reverse())
    expect(expected.objects).toBe(2)
    for (const copy of [[], [avatar, avatar], [{ ...avatar, MimeType: 'text/plain' }, source[1]],
      [{ ...avatar, Metadata: {} }, source[1]], [{ ...avatar, Size: 3 }, source[1]]]) {
      await expect(manifest(file, source, copy)).rejects.toThrow()
    }
    writeFileSync(file, 'SELECT 2;')
    expect((await manifest(file, source, source)).d1Sha256).not.toBe(expected.d1Sha256)
    writeFileSync(file, '')
    await expect(manifest(file, source, source)).rejects.toThrow()
  })

  it('exports and restores disposable D1 and R2 bindings and checks refund isolation', () => {
    const output = execFileSync(process.execPath, ['scripts/ops-recovery.mjs', 'drill'], { encoding: 'utf8', timeout: 25000 })
    expect(JSON.parse(output)).toMatchObject({ ok: true, local: true, objects: 2, refundRevoked: true })
  }, 30000)
})
