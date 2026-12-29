import 'server-only'
import { cms } from '@/packages/storage/server'
import type { User } from '@/payload-types'

export type Input = Record<string, unknown>
export type Result = { error: string; status: number } | { user: User }

export async function authenticate(email: string, password: unknown) {
  if (typeof password !== 'string' || !password || password.length > 512) return null
  const payload = await cms()
  const result = await payload.login({
    collection: 'users', data: { email, password }, depth: 0,
  }).catch(() => null)
  if (!result?.token || !result.user || result.user.disabled || result.user.email !== email) return null
  return { user: result.user, token: result.token }
}
