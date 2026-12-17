import { adminRequest } from '@/packages/operations/http'

async function handle(request: Request) {
  return adminRequest(request, 'categories')
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE }
