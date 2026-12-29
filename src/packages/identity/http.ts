import { signIn } from './login'
import { signOut } from './lib/account'
import { sameOrigin } from '@/packages/http/origin'
import { readBody } from './lib/body'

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
