import { adminRequest } from '@/lib/admin-api'

async function handle(request: Request) {
  return adminRequest(request, 'categories')
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE }
