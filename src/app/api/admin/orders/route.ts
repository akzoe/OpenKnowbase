import { adminRequest } from '@/packages/operations/http'

export async function GET(request: Request) {
  return adminRequest(request, 'orders')
}
