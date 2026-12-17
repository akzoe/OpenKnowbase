import { getPayload, type Payload } from 'payload'
import config, { d1, r2 } from '@payload-config'

// Shared by server code and the seed CLI. Local API callers enforce viewer access.
export async function cms(): Promise<Payload> {
  return getPayload({ config })
}

export async function database(): Promise<D1Database> {
  return d1
}

export async function avatarBucket(): Promise<R2Bucket> {
  return r2
}
