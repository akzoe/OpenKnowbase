import { v1Response } from '@/packages/http/responses'

const postsMessage = 'The public posts API has been retired. Read notes on the site.'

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
  return gone('This endpoint has been retired.')
}
