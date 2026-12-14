import { isReady, v1Response } from '@/lib/account-api'

export async function GET(request: Request) {
  if (await isReady()) return v1Response(request, { status: 'ready' })
  return v1Response(request, null, 503, {
    code: 'SERVICE_UNAVAILABLE',
    message: 'Service is not ready',
  })
}
