import fs from 'fs'
import path from 'path'
import { sqliteD1Adapter } from '@payloadcms/db-d1-sqlite'
import { buildConfig, type Config } from 'payload'
import { fileURLToPath } from 'url'
import { type CloudflareContext, getCloudflareContext } from '@opennextjs/cloudflare'
import type { GetPlatformProxyOptions } from 'wrangler'
import { r2Storage } from '@payloadcms/storage-r2'

import { Users } from './collections/Users'
import { Media } from './collections/Media'
import {
  AuditEvents,
  Grants,
  KnowledgeBases,
  Notes,
  Orders,
  ProductVersions,
  ReadingHistory,
} from './collections/Domain'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)
const realpath = (value: string) => {
  try {
    return fs.existsSync(value) ? fs.realpathSync(value) : undefined
  } catch {
    return undefined
  }
}

const isProduction = process.env.NODE_ENV === 'production'
const isLocal = process.env.OKB_LOCAL === '1'
const remoteMigration =
  !isLocal &&
  isProduction &&
  process.env.OKB_REMOTE_MIGRATE === '1' &&
  realpath(process.argv[1])?.endsWith(path.join('payload', 'bin.js')) &&
  process.argv[2] === 'migrate'

const cloudflareLogger: Config['logger'] = {
  options: { level: process.env.PAYLOAD_LOG_LEVEL || 'info', base: null },
  destination: { write: (line: string) => console.log(line.trimEnd()) },
}

// Only the deployed Worker uses its native bindings. Node builds, preview servers,
// generators and ordinary migrations share the local Wrangler database.
const cloudflare =
  !isLocal && globalThis.navigator?.userAgent === 'Cloudflare-Workers'
    ? getCloudflareContext()
    : await getCloudflareContextFromWrangler()

export const d1 = cloudflare.env.D1
export const r2 = cloudflare.env.R2

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
    components: {
      beforeDashboard: ['@/app/(payload)/Brand#DashboardHeader'],
      graphics: {
        Icon: '@/app/(payload)/Brand#Icon',
        Logo: '@/app/(payload)/Brand#Logo',
      },
    },
    theme: 'all',
    meta: {
      // Appended to every admin page <title> (e.g. "Login · OpenKnowbase 后台").
      // appendTitleSuffix joins with a single space, hence the leading bullet.
      titleSuffix: '· OpenKnowbase 后台',
      icons: [{ url: '/openknowbase.svg' }],
    },
  },
  collections: [
    Users,
    Media,
    KnowledgeBases,
    ProductVersions,
    Notes,
    Orders,
    Grants,
    ReadingHistory,
    AuditEvents,
  ],
  defaultDepth: 0,
  graphQL: { disable: true },
  secret: process.env.PAYLOAD_SECRET || '',
  // Cloudflare Workers caps PBKDF2 iterations well below Payload's 600k default
  // (verification throws NotSupportedError and every login returns HTTP 500).
  // 100k is Payload's supported Workers-compatible value; see
  // payload/dist/auth/strategies/local/generatePasswordSaltHash.js.
  // Verified in production: a 600k-hashed admin fails with 500 while an
  // identical 100k-hashed admin logs in with HTTP 200.
  auth: { passwordHashIterations: 100000 },
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: sqliteD1Adapter({
    binding: d1,
    // Local D1 also relies on migrations for partial indexes and subsite tables.
    push: false,
  }),
  logger: isProduction ? cloudflareLogger : undefined,
  plugins: [
    r2Storage({
      bucket: r2,
      collections: { media: true },
    }),
  ],
})

// Adapted from https://github.com/opennextjs/opennextjs-cloudflare/blob/d00b3a13e42e65aad76fba41774815726422cc39/packages/cloudflare/src/api/cloudflare-context.ts#L328C36-L328C46
function getCloudflareContextFromWrangler(): Promise<CloudflareContext> {
  if (remoteMigration) return createContext()
  // Next can load this config in multiple bundles. A second local workerd can lock the same SQLite file.
  const local = globalThis as typeof globalThis & { openKnowbaseLocalContext?: Promise<CloudflareContext> }
  return local.openKnowbaseLocalContext ??= createContext()
}

function createContext(): Promise<CloudflareContext> {
  return import(/* webpackIgnore: true */ `${'__wrangler'.replaceAll('_', '')}`).then(
    ({ getPlatformProxy }) =>
      getPlatformProxy({
        environment: remoteMigration ? 'migrations' : undefined,
        remoteBindings: remoteMigration === true,
      } satisfies GetPlatformProxyOptions),
  )
}
