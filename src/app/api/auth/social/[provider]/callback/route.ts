import { receiveSocial } from '@/lib/social-http'

export async function POST(request: Request, context: { params: Promise<{ provider: string }> }) {
  const { provider } = await context.params
  return receiveSocial(request, provider)
}
