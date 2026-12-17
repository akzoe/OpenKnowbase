import { signIn, signOut } from '@/packages/identity/login'
import { sameOrigin } from '@/packages/http/origin'

export { sameOrigin }

export async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return null
  }
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  return Object.fromEntries(Object.entries(body))
}

export async function authResponse(request: Request, action: 'login' | 'logout') {
  const headers = { 'Cache-Control': 'private, no-store' }
  const fail = (error: string, status: number) => Response.json({ error }, { status, headers })
  if (!sameOrigin(request)) return fail('Invalid verification request.', 403)
  try {
    if (action === 'logout') {
      await signOut()
    } else {
      const input = await readBody(request)
      if (!input) return fail('Enter your email or existing phone number and password.', 400)
      const result = await signIn(input)
      if ('error' in result) return fail(result.error, result.status)
    }
    return Response.json({ success: true }, { headers })
  } catch {
    return fail('Account service unavailable.', 503)
  }
}
