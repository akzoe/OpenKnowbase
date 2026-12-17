import { readFileSync } from 'node:fs'

const worker = {
  site: ['OKB_ENV', 'OKB_SITE_URL', 'PAYLOAD_SECRET'],
  resend: ['RESEND_API_KEY', 'OKB_EMAIL_FROM'],
  google: ['OKB_GOOGLE_CLIENT_ID', 'OKB_GOOGLE_CLIENT_SECRET'],
  apple: ['OKB_APPLE_CLIENT_ID', 'OKB_APPLE_TEAM_ID', 'OKB_APPLE_KEY_ID', 'OKB_APPLE_PRIVATE_KEY'],
  airwallexDemo: [
    'AIRWALLEX_ENV', 'AIRWALLEX_CLIENT_ID', 'AIRWALLEX_API_KEY',
    'AIRWALLEX_ACCOUNT_ID', 'AIRWALLEX_WEBHOOK_SECRET',
  ],
  billing: ['AIRWALLEX_SETTLEMENT_CURRENCIES'],
  reconcile: ['OKB_RECONCILE_SECRET'],
}

function generate(origin) {
  return {
    worker,
    scheduler: ['OKB_ENV', 'OKB_SITE_URL', ...worker.reconcile, 'HC_URL'],
    callbacks: {
      google: `${origin}/api/auth/social/google/callback`,
      apple: `${origin}/api/auth/social/apple/callback`,
      airwallex: `${origin}/api/payments/airwallex/webhook`,
      reconcile: `${origin}/api/internal/payments/reconcile`,
    },
  }
}

function check() {
  const bindings = JSON.parse(readFileSync(0, 'utf8'))?.resources?.bindings
  if (!Array.isArray(bindings) || bindings.some(item => typeof item?.name !== 'string' || !item.name.trim())) {
    throw Error()
  }
  const present = new Set(bindings.map(item => item.name))
  const missing = {}
  for (const [group, names] of Object.entries(worker)) {
    const absent = names.filter(name => !present.has(name))
    if (absent.length) missing[group] = absent
  }
  if (Object.keys(missing).length) process.exitCode = 1
  return { missing }
}

const { OKB_ENV, OKB_STAGING_SUBDOMAIN: domain, OKB_LOCAL, OKB_SANDBOX } = process.env
const [action, ...extra] = process.argv.slice(2)
if (extra.length || !['generate', 'check'].includes(action) || OKB_ENV !== 'staging' ||
    OKB_LOCAL === '1' || OKB_SANDBOX === '1' || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain ?? '')) {
  console.error('请在独立预生产环境设置 OKB_ENV 和 OKB_STAGING_SUBDOMAIN，使用 generate 或 check。')
  process.exitCode = 2
} else {
  try {
    const result = action === 'generate' ? generate(`https://openknowbase-staging.${domain}.workers.dev`) : check()
    console.log(JSON.stringify(result, null, 2))
  } catch {
    console.error('请从标准输入提供含 resources.bindings 名称的 Wrangler 版本 JSON。')
    process.exitCode = 2
  }
}
