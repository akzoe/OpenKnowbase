import { adminRequest } from '@/packages/operations/http'

async function handle(request: Request) {
  return adminRequest(request, 'reports')
}

export { handle as GET, handle as PATCH }
