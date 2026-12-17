import { publicCreator } from '@/packages/discovery/creator'

export async function GET(_request: Request, { params }: { params: Promise<{ username: string }> }) {
  const result = await publicCreator((await params).username)
  return Response.json(result.status === 200 ? result.data : { error: result.error }, {
    status: result.status, headers: { 'Cache-Control': 'private, no-store' },
  })
}
