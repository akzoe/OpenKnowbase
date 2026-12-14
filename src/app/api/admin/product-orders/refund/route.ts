import { adminRequest } from '@/lib/admin-api'

export async function POST(request: Request) {
  return adminRequest(request, 'refund')
}
