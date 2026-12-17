import { subsiteRequest } from '@/packages/subsites/http'

async function handle(request: Request, context: { params: Promise<{ segments?: string[] }> }) {
  const { segments = [] } = await context.params
  return subsiteRequest(request, segments, 'management')
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE }
