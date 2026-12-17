import { receiveSocial } from '@/packages/social/login'

export async function POST(request: Request, context: { params: Promise<{ provider: string }> }) {
  const { provider } = await context.params
  return receiveSocial(request, provider)
}
