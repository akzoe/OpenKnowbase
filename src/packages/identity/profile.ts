import { profileFields } from './me'
import { v1Response } from '@/packages/http/responses'
import { viewer } from '@/packages/identity/session'
import { readBody, sameOrigin } from '@/packages/identity/http'
import { deleteReader, updateProfile } from '@/packages/identity/login'

export { GET } from '@/packages/identity/me'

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
