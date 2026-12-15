import { isReady } from '@/lib/account-api'

export async function GET() {
  const ready = await isReady()
  return Response.json(
    { status: ready ? 'ready' : 'not_ready' },
    { status: ready ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  )
}
