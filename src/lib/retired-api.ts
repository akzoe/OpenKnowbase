import { v1Response } from '@/lib/account-api'

const postsMessage = '帖子公开接口已停用，请从笔记页面阅读。'

function gone(error: string) {
  return Response.json({ error }, { status: 410, headers: { 'Cache-Control': 'no-store' } })
}

export function retiredPosts() {
  return gone(postsMessage)
}

export function retiredV1Posts(request: Request) {
  return v1Response(request, null, 410, { code: 'NOT_FOUND', message: postsMessage })
}

export function retiredFeature() {
  return gone('此接口已停用。')
}
