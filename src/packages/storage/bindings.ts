import fs from 'fs'
import path from 'path'
import { type CloudflareContext, getCloudflareContext } from '@opennextjs/cloudflare'
import type { GetPlatformProxyOptions } from 'wrangler'

const realpath = (value: string) => {
  try {
    return fs.existsSync(value) ? fs.realpathSync(value) : undefined
  } catch {
    return undefined
  }
}

const isLocal = process.env.OKB_LOCAL === '1'
const remoteMigration =
  !isLocal &&
  process.env.NODE_ENV === 'production' &&
  process.env.OKB_REMOTE_MIGRATE === '1' &&
  realpath(process.argv[1])?.endsWith(path.join('payload', 'bin.js')) &&
  process.argv[2] === 'migrate'

// Read the current Worker's bindings without loading Payload or falling back to Wrangler.
export async function storageBindings() {
  if (!isLocal && globalThis.navigator?.userAgent === 'Cloudflare-Workers') {
    return getCloudflareContext().env
  }
  return (await getCloudflareContextFromWrangler()).env
}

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
