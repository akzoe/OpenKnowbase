import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'

const origin = 'https://openknowbase-staging.example.workers.dev'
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

function run(action: string, input = '', env: Record<string, string> = {}) {
  const result = spawnSync(process.execPath, ['scripts/staging-services.mjs', action], {
    encoding: 'utf8', input,
    env: {
      NODE_ENV: 'test', OKB_ENV: 'staging', OKB_STAGING_SUBDOMAIN: 'example',
      PAYLOAD_SECRET: '', OKB_SITE_URL: origin, RESEND_API_KEY: 'private-marker', ...env,
    },
  })
  expect(result.stdout + result.stderr).not.toContain('private-marker')
  return result
}

it('lists only staging callbacks and names, keeping the heartbeat off the Worker', () => {
  const result = run('generate')
  expect(result.status).toBe(0)
  expect(JSON.parse(result.stdout)).toEqual({
    worker,
    scheduler: ['OKB_ENV', 'OKB_SITE_URL', 'OKB_RECONCILE_SECRET', 'HC_URL'],
    callbacks: {
      google: `${origin}/api/auth/social/google/callback`,
      apple: `${origin}/api/auth/social/apple/callback`,
      airwallex: `${origin}/api/payments/airwallex/webhook`,
      reconcile: `${origin}/api/internal/payments/reconcile`,
    },
  })
})

it('checks only binding names and reports gaps by service', () => {
  const names = Object.values(worker).flat()
  const version = (list: string[]) => JSON.stringify({
    resources: { bindings: [...list, 'private-marker'].map(name => ({ name, text: 'private-marker' })) },
  })
  const complete = run('check', version(names))
  expect(complete.status).toBe(0)
  expect(JSON.parse(complete.stdout)).toEqual({ missing: {} })

  const missing = { resend: ['RESEND_API_KEY'], billing: worker.billing, reconcile: worker.reconcile }
  const absent = new Set(Object.values(missing).flat())
  const partial = run('check', version(names.filter(name => !absent.has(name))))
  expect(partial.status).toBe(1)
  expect(JSON.parse(partial.stdout)).toEqual({ missing })
})

it('rejects invalid version data without printing it', () => {
  for (const input of ['{"private-marker":', '{}', '{"resources":{"bindings":[{"text":"private-marker"}]}}']) {
    expect(run('check', input)).toMatchObject({ status: 2, stdout: '' })
  }
})

it('rejects production, sandbox and invalid subdomains', () => {
  const invalid: Record<string, string>[] = [
    { OKB_ENV: 'production' }, { OKB_SANDBOX: '1' }, { OKB_STAGING_SUBDOMAIN: 'bad/host' },
  ]
  for (const env of invalid) {
    expect(run('generate', '', env)).toMatchObject({ status: 2, stdout: '' })
  }
})
