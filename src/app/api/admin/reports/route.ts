import { adminRequest } from '@/lib/admin-api'

async function handle(request: Request) {
  return adminRequest(request, 'reports')
}

export { handle as GET, handle as PATCH }
