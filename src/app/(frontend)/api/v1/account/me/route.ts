import { v1Response } from '@/lib/account-api'
import { viewer } from '@/lib/auth'

export async function GET(request: Request) {
  try {
    const user = await viewer()
    if (!user || user.disabled) {
      return v1Response(request, null, 401, {
        code: 'UNAUTHORIZED',
        message: 'Authentication is required',
      })
    }
    const { id, username, displayName, bio, role, createdAt } = user
    return v1Response(request, { user: { id, username, displayName, bio, role, createdAt } })
  } catch {
    return v1Response(request, null, 500, { code: 'INTERNAL_ERROR', message: 'Couldn’t load your account' })
  }
}
