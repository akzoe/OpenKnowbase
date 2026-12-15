import { v1Response } from '@/lib/account-api'
import { viewer } from '@/lib/auth'
import { readBody, sameOrigin } from '@/lib/identity-http'
import { deleteReader, updateProfile } from '@/lib/identity-operations'

export { GET } from '../me/route'

async function change(request: Request, remove: boolean) {
  const fail = (status: number, message: string) => {
    const code = status === 401 ? 'UNAUTHORIZED' : status === 403 ? 'FORBIDDEN'
      : status === 503 ? 'SERVICE_UNAVAILABLE' : 'VALIDATION_FAILED'
    return v1Response(request, null, status, { code, message })
  }
  if (!sameOrigin(request)) return fail(403, '验证请求无效。')
  try {
    const actor = await viewer()
    if (!actor) return fail(401, '请先登录。')
    const input = await readBody(request)
    if (!input) return fail(400, '请输入有效的账户信息。')
    const result = remove ? await deleteReader(actor, input) : await updateProfile(actor, input)
    if ('error' in result) return fail(result.status, result.error)
    if (remove) return v1Response(request, { status: 'deleted' })
    const { id, username, displayName, bio, role, createdAt } = result.user
    return v1Response(request, { user: { id, username, displayName, bio, role, createdAt } })
  } catch {
    return fail(503, '账户服务暂不可用。')
  }
}

export async function PATCH(request: Request) {
  return change(request, false)
}

export async function DELETE(request: Request) {
  return change(request, true)
}
