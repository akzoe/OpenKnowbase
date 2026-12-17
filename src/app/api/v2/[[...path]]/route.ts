import { api } from '@/packages/http'

async function handle(request: Request) {
  return api.fetch(request)
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE, handle as PUT }
