import { hasRole } from '@/packages/identity/roles'
import 'server-only'
import type { Context, MiddlewareHandler } from 'hono'
import { z } from 'zod'
import { v1Response } from '@/packages/http/responses'
import { viewer } from '@/packages/identity/session'
import type { User } from '@/payload-types'

export type Env = { Variables: { actor: User } }

export const id = z.string().regex(/^[1-9]\d{0,15}$/).transform(Number).pipe(z.int().positive())
export const page = id.pipe(z.int().max(100_000)).default(1)
export const reference = z.string().regex(/^[a-zA-Z0-9-]{1,128}$/)
export const reason = z.string().trim().min(1).max(500)
export const cursor = id.default(Number.MAX_SAFE_INTEGER)

export function ok(c: Context, data: unknown, status = 200) {
  return v1Response(c.req.raw, data, status)
}

const codes: Record<number, string> = {
  400: 'VALIDATION_FAILED', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED', 409: 'CONFLICT', 413: 'PAYLOAD_TOO_LARGE', 415: 'UNSUPPORTED_MEDIA_TYPE',
  429: 'RATE_LIMITED', 503: 'SERVICE_UNAVAILABLE',
}

export function fail(c: Context, status: number, message: string, details?: unknown) {
  return v1Response(c.req.raw, null, status, { code: codes[status] ?? 'INTERNAL_ERROR', message, details })
}

export function found(c: Context, data: unknown) {
  return data == null ? fail(c, 404, 'Resource not found.') : ok(c, data)
}

export function saved(c: Context, changed = true) {
  return changed ? ok(c, { saved: true }) : fail(c, 409, 'Unable to apply the change. Check the current state.')
}

export function session(role?: User['role']): MiddlewareHandler<Env> {
  return async (c, next) => {
    const actor = await viewer()
    if (!actor || actor.disabled) return fail(c, 401, 'Sign in first.')
    if (role && !hasRole(actor, role)) return fail(c, 403, 'Insufficient permissions.')
    c.set('actor', actor)
    await next()
  }
}

export async function body<T>(c: Context, schema: z.ZodType<T>) {
  return schema.parse(await c.req.raw.json().catch(() => null))
}

export function form(values: Record<string, string | number | boolean | undefined>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) data.set(key, value === true ? 'on' : String(value))
  }
  return data
}

// Only for existing JSON handlers with a flat response. Never proxy to a client-supplied URL.
export async function adapt(c: Context, response: Promise<Response>) {
  const result = await response
  if (result.status === 204) return result
  const data = await result.json()
  if (result.ok) return ok(c, data, result.status)
  const error = z.object({ error: z.string(), paymentUrl: z.string().optional() }).safeParse(data).data
  return fail(c, result.status, error?.error ?? 'Request failed.', error?.paymentUrl ? { paymentUrl: error.paymentUrl } : undefined)
}
