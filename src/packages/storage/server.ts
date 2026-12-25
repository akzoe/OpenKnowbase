import type { Payload } from 'payload'
import { storageBindings } from './bindings'

// Shared by server code and the seed CLI. Local API callers enforce viewer access.
export async function cms(): Promise<Payload> {
  const [{ getPayload }, { default: config }] = await Promise.all([
    import('payload'),
    import('@payload-config'),
  ])
  return getPayload({ config })
}

export async function database(): Promise<D1Database> {
  return (await storageBindings()).D1
}

export async function avatarBucket(): Promise<R2Bucket> {
  return (await storageBindings()).R2
}
