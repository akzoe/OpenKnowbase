import { isReady } from '@/packages/health/server'

export async function GET() {
  const ready = await isReady()
  return Response.json(
    { status: ready ? 'ready' : 'not_ready' },
    { status: ready ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  )
}
