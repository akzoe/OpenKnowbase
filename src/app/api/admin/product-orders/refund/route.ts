import { adminRequest } from '@/packages/operations/http'

export async function POST(request: Request) {
  return adminRequest(request, 'refund')
}
