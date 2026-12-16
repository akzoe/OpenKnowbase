import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { experimental_readRawConfig, unstable_readConfig } from 'wrangler'

const root = fileURLToPath(new URL('../', import.meta.url))
const name = 'openknowbase-staging'

export function stagingConfig(env) {
  const { rawConfig: production } = experimental_readRawConfig({ config: join(root, 'wrangler.jsonc') })
  const id = env.OKB_STAGING_D1_ID
  const domain = env.OKB_STAGING_SUBDOMAIN
  if (production.name !== 'openknowbase' || env.OKB_ENV !== 'staging' ||
      env.OKB_LOCAL === '1' || env.OKB_SANDBOX === '1' || env.OKB_REMOTE_MIGRATE === '1' ||
      env.CLOUDFLARE_ENV || (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_ACCOUNT_ID !== production.account_id)) {
    throw Error('请从生产配置所在的原仓库运行，使用独立的 staging 环境。')
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain ?? '') ||
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id ?? '') || /^0[-0]+$/.test(id)) {
    throw Error('需要预生产 D1 UUID 和 workers.dev 子域名。')
  }
  for (const config of [production, ...Object.values(production.env)]) {
    if (config.name === name || config.d1_databases.some(db =>
      db.database_id.toLowerCase() === id || db.database_name === name) ||
      config.r2_buckets.some(bucket => bucket.bucket_name === name)) {
      throw Error('禁止复用生产 Worker、D1 或 R2。')
    }
  }
  const vars = { OKB_ENV: 'staging', OKB_SITE_URL: `https://${name}.${domain}.workers.dev` }
  const d1 = { binding: 'D1', database_id: id, database_name: name }
  const r2_buckets = [{ binding: 'R2', bucket_name: name, remote: false }]
  return {
    name,
    account_id: production.account_id,
    main: 'scripts/staging-worker.mjs',
    assets: { directory: '.open-next/assets', binding: 'ASSETS' },
    compatibility_date: production.compatibility_date,
    compatibility_flags: production.compatibility_flags,
    workers_dev: true,
    preview_urls: false,
    observability: { enabled: true },
    vars,
    d1_databases: [{ ...d1, remote: false }],
    r2_buckets,
    env: { migrations: { vars, d1_databases: [{ ...d1, remote: true }], r2_buckets } },
  }
}

export function checkStaging(directory, env) {
  const expected = stagingConfig(env)
  const config = join(directory, 'wrangler.jsonc')
  if (readdirSync(directory).some(file => /^wrangler\.(toml|json)$|^\.env($|\.(?!example$))|^\.dev\.vars/.test(file)) ||
      readFileSync(config, 'utf8') !== JSON.stringify(expected, null, 2) + '\n') {
    throw Error('预生产配置不匹配，或存在其他配置文件。')
  }
  for (const target of [undefined, 'migrations']) {
    const value = unstable_readConfig({ config, env: target })
    const [db] = value.d1_databases
    if (value.vars.OKB_ENV !== 'staging' || db.database_id !== env.OKB_STAGING_D1_ID ||
        db.remote !== Boolean(target) || value.r2_buckets[0].bucket_name !== name ||
        (!target && value.name !== name)) throw Error('Wrangler 解析后的绑定不匹配。')
  }
  return expected.vars.OKB_SITE_URL
}

export function generateStaging(env) {
  const config = stagingConfig(env)
  const tmp = join(root, 'tmp')
  mkdirSync(tmp, { recursive: true })
  const directory = mkdtempSync(join(tmp, 'okb-staging-'))
  try {
    writeFileSync(join(directory, 'wrangler.jsonc'), JSON.stringify(config, null, 2) + '\n', { flag: 'wx' })
    checkStaging(directory, env)
    return directory
  } catch (error) {
    rmSync(directory, { recursive: true, force: true })
    throw error
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action, directory] = process.argv.slice(2)
  if (action === 'generate' && !directory) console.log(generateStaging(process.env))
  else if (action === 'check' && directory) console.log(checkStaging(directory, process.env))
  else throw Error('使用 generate 或 check <预生产副本目录>。')
}
