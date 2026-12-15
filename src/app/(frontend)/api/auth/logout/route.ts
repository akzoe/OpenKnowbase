import { authResponse } from '@/lib/identity-http'

export async function POST(request: Request) {
  return authResponse(request, 'logout')
}
