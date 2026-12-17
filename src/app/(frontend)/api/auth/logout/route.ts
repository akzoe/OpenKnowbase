import { authResponse } from '@/packages/identity/http'

export async function POST(request: Request) {
  return authResponse(request, 'logout')
}
