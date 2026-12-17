import { isReady } from './server'
import { v1Response } from '@/packages/http/responses'

export async function GET(request: Request) {
  if (await isReady()) return v1Response(request, { status: 'ready' })
  return v1Response(request, null, 503, {
    code: 'SERVICE_UNAVAILABLE',
    message: 'Service is not ready',
  })
}
