import { createHash, randomUUID } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { experimental_readRawConfig } from 'wrangler'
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

describe('Cloudflare operations', () => {
  it('keeps preview storage local and targets the same database for production migrations', () => {
    const { rawConfig } = experimental_readRawConfig({ config: 'wrangler.jsonc' })
    expect(rawConfig.name).toBe('openknowbase')
    const database = rawConfig.d1_databases![0]
    expect(database).toMatchObject({ binding: 'D1', database_name: 'openknowbase', remote: false })
    expect(rawConfig.env?.migrations?.d1_databases).toEqual([{ ...database, remote: true }])
    expect(rawConfig.r2_buckets?.[0].remote).not.toBe(true)
    expect(rawConfig.env?.migrations?.r2_buckets?.[0].remote).toBe(false)
  })

  it('rejects stale, unapproved, switched or split deployments and tampered evidence', () => {
    const dir = temporary()
    const data = 'run-123'
    const digest = createHash('sha256').update(data).digest('hex')
    const record = {
      format: 2, commit: 'b'.repeat(40), origin: 'https://example.test', rollback: randomUUID(),
      checkedAt: new Date().toISOString(), approval: 'change-42', migrationBackwardCompatible: true,
      alertsClear: true, ci: digest, worker: digest, previewSmoke: digest, backupManifest: digest, restoreDrill: digest,
    }
    const state = (version_id: string) => ({ versions: [{ version_id, percentage: 100 }] })
    const current = state(record.rollback)
    const other = state(randomUUID())
    expect(gate(record, current, record.commit)).toMatchObject({ ok: true, rollback: record.rollback })
    expect(() => gate(record, current, record.commit, Date.now() + 3601000)).toThrow()
    expect(() => gate(record, current, 'c'.repeat(40))).toThrow()
    expect(() => gate(record, other, record.commit)).toThrow()
    expect(() => gate(record, { versions: [...current.versions, ...other.versions] }, record.commit)).toThrow()
    for (const change of [{ approval: '' }, { worker: null }, { alertsClear: false }, { migrationBackwardCompatible: false },
      { origin: 'https://openknowbase-staging.example.workers.dev' }, { origin: 'http://example.test' }, { staging: randomUUID() }]) {
      expect(() => gate({ ...record, ...change }, current, record.commit)).toThrow()
    }
    expect(() => verifyEvidence(dir, record)).toThrow()
    const backup = { format: 1, d1Bytes: 1, d1Sha256: digest, inventorySha256: digest, objects: 2 }
    const save = (name: 'ci' | 'worker' | 'previewSmoke' | 'backupManifest' | 'restoreDrill', value: object | string) => {
      const json = typeof value === 'string' ? value : JSON.stringify(value)
      writeFileSync(join(dir, name), json)
      record[name] = createHash('sha256').update(json).digest('hex')
    }
    const report = (kind: string) => ({
      commit: record.commit, command: 'bash scripts/wf-ubuntu.sh ' + kind, sourceSha256: digest,
      environment: 'wf-ubuntu Docker offline', workspace: '/home/wf-ubuntu/openknowbase-20261214/run.abcdefgh',
      checks: ['passed'], exitCode: 0,
    })
    save('ci', report('ci'))
    save('worker', report('worker'))
    const preview = () => ({
      commit: record.commit, environment: 'ubuntu-local', payments: 'sandbox', ci: record.ci, worker: record.worker,
      ready: true, purchase: true, refund: true, revoked: true, media: true,
    })
    save('backupManifest', backup)
    save('restoreDrill', { ...backup, ok: true, local: true, refundRevoked: true })
    const smoke = preview()
    for (const change of [{ revoked: false }, { environment: 'staging' }, { ci: 'a'.repeat(64) }, { commit: 'c'.repeat(40) }]) {
      save('previewSmoke', { ...smoke, ...change })
      expect(() => verifyEvidence(dir, record)).toThrow()
    }
    save('previewSmoke', smoke)
    verifyEvidence(dir, record)
    for (const kind of ['ci', 'worker'] as const) {
      const valid = report(kind)
      for (const invalid of ['run-123', { ...valid, exitCode: 1 }, { ...valid, exitCode: undefined },
        { ...valid, commit: 'c'.repeat(40) }, { ...valid, checks: [] }, { ...valid, sourceSha256: 'bad' },
        { ...valid, environment: 'other' }, report(kind === 'ci' ? 'worker' : 'ci')]) {
        save(kind, invalid)
        save('previewSmoke', preview())
        expect.soft(() => verifyEvidence(dir, record)).toThrow()
      }
      save(kind, valid)
      save('previewSmoke', preview())
    }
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
