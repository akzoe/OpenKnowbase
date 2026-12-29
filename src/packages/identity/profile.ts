import type { User } from '@/payload-types'
import { v1Response } from '@/packages/http/responses'
import { viewer } from '@/packages/identity/session'
import { sameOrigin } from '@/packages/http/origin'
import { readBody } from './lib/body'
import { deleteReader, updateProfile } from './lib/account'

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

function profileFields({ id, username, displayName, bio, role, createdAt }: Pick<User, 'id' | 'username' | 'displayName' | 'bio' | 'role' | 'createdAt'>) {
  return { user: { id, username, displayName, bio, role, createdAt } }
}

async function change(request: Request, remove: boolean) {
  const fail = (status: number, message: string) => {
    const code = status === 401 ? 'UNAUTHORIZED' : status === 403 ? 'FORBIDDEN'
      : status === 503 ? 'SERVICE_UNAVAILABLE' : 'VALIDATION_FAILED'
    return v1Response(request, null, status, { code, message })
  }
  if (!sameOrigin(request)) return fail(403, 'Invalid verification request.')
  try {
    const actor = await viewer()
    if (!actor) return fail(401, 'Sign in first.')
    const input = await readBody(request)
    if (!input) return fail(400, 'Enter valid account details.')
    const result = remove ? await deleteReader(actor, input) : await updateProfile(actor, input)
    if ('error' in result) return fail(result.status, result.error)
    if (remove) return v1Response(request, { status: 'deleted' })
    return v1Response(request, profileFields(result.user))
  } catch {
    return fail(503, 'Account service unavailable.')
  }
}

export async function PATCH(request: Request) {
  return change(request, false)
}

export async function DELETE(request: Request) {
  return change(request, true)
}
