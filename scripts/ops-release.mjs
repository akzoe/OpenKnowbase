import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

export const businessSql = `SELECT
  (SELECT count(*) FROM orders o LEFT JOIN grants g ON g.order_id=o.id
    WHERE (o.status='paid' AND (g.order_id IS NULL OR g.revoked_at IS NOT NULL
      OR g.buyer_id IS NOT o.buyer_id OR g.base_id IS NOT o.base_id))
      OR (o.status='refunded' AND g.order_id IS NOT NULL AND g.revoked_at IS NULL)) AS grant_mismatch,
  (SELECT count(*) FROM orders o LEFT JOIN order_shares s ON s.order_id=o.id
    LEFT JOIN revenue_entries e ON e.order_id=o.id AND e.kind='sale'
    LEFT JOIN revenue_entries r ON r.order_id=o.id AND r.kind='refund'
    WHERE o.provider IN ('airwallex','stripe') AND o.status IN ('pending','paid','refunded') AND
      (s.order_id IS NULL OR (o.status IN ('paid','refunded') AND (e.gross IS NOT o.amount
        OR e.creator_amount IS NOT s.creator_amount)) OR (o.status='refunded' AND
        (r.gross IS NOT -o.amount OR r.creator_amount IS NOT -s.creator_amount)))) AS revenue_mismatch,
  (SELECT count(*) FROM payment_ledger WHERE issue IS NOT NULL OR refund_status='failed') AS payment_issue,
  (SELECT count(*) FROM orders o JOIN payment_ledger l ON o.reference=l.reference
    WHERE (o.status='pending' AND (l.session_id IS NULL OR l.retry_at IS NULL)
      AND julianday(l.started_at)<julianday('now','-30 minutes'))
      OR (l.refund_status='processing' AND julianday(l.reviewed_at)<julianday('now','-30 minutes'))) AS overdue,
  (SELECT count(*) FROM payment_ledger WHERE retry_at < (unixepoch()-600)*1000) AS stalled_retry,
  (SELECT count(*) FROM reconciliation_items i LEFT JOIN reconciliation_reviews r ON i.id=r.item_id
    WHERE i.difference=1 AND r.item_id IS NULL) AS unreviewed`

const count = z.number().int().nonnegative()
const businessResult = z.tuple([z.object({
  success: z.literal(true),
  results: z.tuple([z.strictObject({
    grant_mismatch: count, revenue_mismatch: count, payment_issue: count, overdue: count, stalled_retry: count, unreviewed: count,
  })]),
})])

export function businessReport(input) {
  const [{ results: [counts] }] = businessResult.parse(input)
  return { ok: Object.values(counts).every(value => value === 0), counts }
}

export async function ready(origin, request = fetch) {
  const url = new URL(origin)
  if (url.protocol !== 'https:' || origin !== url.origin) throw Error('需要 HTTPS 站点来源。')
  const response = await request(new URL('/api/health/ready', origin), {
    signal: AbortSignal.timeout(10000), redirect: 'error', cache: 'no-store',
  })
  return { ok: response.status === 200 && (await response.json())?.status === 'ready', http: response.status }
}

export async function reconcile(env, request = fetch) {
  const origin = env.OKB_SITE_URL
  const token = env.OKB_RECONCILE_SECRET?.trim()
  const url = new URL(origin)
  if (!['production', 'staging'].includes(env.OKB_ENV) || env.OKB_LOCAL === '1' || env.OKB_SANDBOX === '1' ||
      origin !== url.origin || url.protocol !== 'https:' || !token || token.length < 32) {
    throw Error('补偿任务配置无效。')
  }
  const response = await request(new URL('/api/internal/payments/reconcile', url), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(50000),
    headers: { Authorization: `Bearer ${token}` },
  })
  if (response.status !== 200) throw Error('补偿接口未成功。')
  const result = z.strictObject({ processed: count.max(4), resolved: count, deferred: count, manual: count })
    .parse(await response.json())
  if (result.processed !== result.resolved + result.deferred + result.manual) throw Error('汇总数不匹配。')
  return { ok: !result.manual, ...result }
}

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
  const reports = {
    previewSmoke: z.strictObject({
      commit: z.literal(record.commit), environment: z.literal('ubuntu-local'),
      ci: z.literal(record.ci), worker: z.literal(record.worker), payments: z.literal('sandbox'),
      ready: z.literal(true), purchase: z.literal(true), refund: z.literal(true),
      revoked: z.literal(true), media: z.literal(true),
    }),
    backupManifest: backup,
    restoreDrill: backup.extend({ ok: z.literal(true), local: z.literal(true), refundRevoked: z.literal(true), objects: z.literal(2) }),
  }
  for (const name of ['ci', 'worker', ...Object.keys(reports)]) {
    const data = readFileSync(join(directory, name))
    if (!data.length || createHash('sha256').update(data).digest('hex') !== record[name]) {
      throw Error('发布证据缺失或内容变化。')
    }
    if (reports[name]) reports[name].parse(JSON.parse(data.toString('utf8')))
  }
}

function main([action, ...args], origin) {
  if (action === 'sql' && args.length === 0) return businessSql
  if (action === 'reconcile' && args.length === 0) return reconcile(process.env)
  if (action === 'ready' && args.length === 1) return ready(args[0])
  if (action === 'business' && args.length === 0) return businessReport(JSON.parse(readFileSync(0, 'utf8')))
  if (action === 'production') {
    const directory = process.env.EVIDENCE
    if (args.length || !directory || process.env.OKB_ENV !== 'production' || process.env.CLOUDFLARE_ENV ||
        process.env.OKB_LOCAL === '1' || process.env.OKB_SANDBOX === '1') throw Error('请核对生产发布环境。')
    const site = new URL(process.env.OKB_SITE_URL)
    if (site.protocol !== 'https:' || site.origin !== process.env.OKB_SITE_URL) throw Error('请核对正式来源。')
    return main(['gate', join(directory, 'release.json'), join(directory, 'prod.json')], site.origin)
  }
  if (action === 'gate' && args.length === 2) {
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
    if (git('status', '--porcelain')) throw Error('工作区有未提交改动。')
    const [record, production] = args.map(path => JSON.parse(readFileSync(path, 'utf8')))
    if (origin && record.origin !== origin) throw Error('正式来源与发布记录不符。')
    const result = gate(record, production, git('rev-parse', 'HEAD'))
    verifyEvidence(dirname(args[0]), record)
    return result
  }
  throw Error('使用 sql、ready <origin>、business、reconcile、production 或 gate <record> <production>。')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await main(process.argv.slice(2))
    console.log(typeof result === 'string' ? result : JSON.stringify(result))
    if (result.ok === false) process.exitCode = 1
  } catch {
    console.error(JSON.stringify({ ok: false, error: '操作失败，请检查输入、站点、Git 状态和发布记录。' }))
    process.exitCode = 2
  }
}
