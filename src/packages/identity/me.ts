import type { User } from '@/payload-types'
import { v1Response } from '@/packages/http/responses'
import { viewer } from '@/packages/identity/session'

export async function GET(request: Request) {
  try {
    const user = await viewer()
    if (!user || user.disabled) {
      return v1Response(request, null, 401, {
        code: 'UNAUTHORIZED',
        message: 'Authentication is required',
      })
    }
    return v1Response(request, profileFields(user))
  } catch {
    return v1Response(request, null, 500, { code: 'INTERNAL_ERROR', message: 'Couldn’t load your account' })
  }
}

export function profileFields({ id, username, displayName, bio, role, createdAt }: Pick<User, 'id' | 'username' | 'displayName' | 'bio' | 'role' | 'createdAt'>) {
  return { user: { id, username, displayName, bio, role, createdAt } }
}
