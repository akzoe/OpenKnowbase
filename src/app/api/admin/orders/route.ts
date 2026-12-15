import { adminRequest } from '@/lib/admin-api'

export async function GET(request: Request) {
  return adminRequest(request, 'orders')
}
