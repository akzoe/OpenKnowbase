import { integrationRequest } from '@/lib/integration-api'

async function handle(request: Request, context: { params: Promise<{ segments?: string[] }> }) {
  const { segments = [] } = await context.params
  return integrationRequest(request, segments)
}

export { handle as GET, handle as POST }
