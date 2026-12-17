import { subsiteRequest } from '@/packages/subsites/http'

async function handle(request: Request, context: { params: Promise<{ segments: string[] }> }) {
  const { segments } = await context.params
  return subsiteRequest(request, segments, 'public')
}

export { handle as GET, handle as POST }
