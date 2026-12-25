import path from 'path'
import { sqliteD1Adapter } from '@payloadcms/db-d1-sqlite'
import { buildConfig, type Config } from 'payload'
import { fileURLToPath } from 'url'
import { r2Storage } from '@payloadcms/storage-r2'

import { storageBindings } from './packages/storage/bindings'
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
const isProduction = process.env.NODE_ENV === 'production'

const cloudflareLogger: Config['logger'] = {
  options: { level: process.env.PAYLOAD_LOG_LEVEL || 'info', base: null },
  destination: { write: (line: string) => console.log(line.trimEnd()) },
}

export const { D1: d1, R2: r2 } = await storageBindings()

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
