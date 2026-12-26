import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const count = z.number().int().nonnegative()
const version = z.uuid()
const status = z.object({ versions: z.tuple([z.object({ version_id: version, percentage: z.literal(100) })]) })
const digest = z.string().regex(/^[0-9a-f]{64}$/)
const proof = z.string().trim().min(1)
const release = z.strictObject({
  format: z.literal(2),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  origin: z.string().refine(value => URL.canParse(value) && new URL(value).protocol === 'https:' &&
    new URL(value).origin === value && !new URL(value).hostname.startsWith('openknowbase-staging.')),
  rollback: version,
  checkedAt: z.iso.datetime(),
  ci: digest,
  worker: digest,
  previewSmoke: digest,
  backupManifest: digest,
  restoreDrill: digest,
  migrationBackwardCompatible: z.literal(true),
  alertsClear: z.literal(true),
  approval: proof,
})

export function gate(input, production, head, now = Date.now()) {
  const record = release.parse(input)
  const age = now - Date.parse(record.checkedAt)
  if (age < 0 || age > 60 * 60 * 1000 || record.commit !== head ||
      status.parse(production).versions[0].version_id !== record.rollback) {
    throw Error('发布记录已过期，或版本不匹配。')
  }
  return { ok: true, tag: `okb-${head.slice(0, 12)}`, rollback: record.rollback }
}

const backup = z.object({
  format: z.literal(1), d1Bytes: z.number().int().positive(), d1Sha256: digest,
  objects: count, inventorySha256: digest,
})

export function verifyEvidence(directory, record) {
  const run = mode => z.strictObject({
    commit: z.literal(record.commit), command: z.literal('bash scripts/wf-ubuntu.sh ' + mode),
    environment: z.literal('wf-ubuntu Docker offline'), workspace: proof,
    sourceSha256: digest, checks: z.array(proof).min(1), exitCode: z.literal(0),
  })
  const reports = {
    ci: run('ci'),
    worker: run('worker'),
    previewSmoke: z.strictObject({
      commit: z.literal(record.commit), environment: z.literal('ubuntu-local'),
      ci: z.literal(record.ci), worker: z.literal(record.worker), payments: z.literal('sandbox'),
      ready: z.literal(true), purchase: z.literal(true), refund: z.literal(true),
      revoked: z.literal(true), media: z.literal(true),
    }),
    backupManifest: backup,
    restoreDrill: backup.extend({ ok: z.literal(true), local: z.literal(true), refundRevoked: z.literal(true), objects: z.literal(2) }),
  }
  for (const [name, schema] of Object.entries(reports)) {
    const data = readFileSync(join(directory, name))
    if (!data.length || createHash('sha256').update(data).digest('hex') !== record[name]) {
      throw Error('发布证据缺失或内容变化。')
    }
    schema.parse(JSON.parse(data.toString('utf8')))
  }
}
