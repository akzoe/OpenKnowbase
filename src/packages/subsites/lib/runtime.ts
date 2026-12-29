import 'server-only'
import { openSubsite } from '../create'

export async function createApiSubsiteService() {
  const { database } = await import('@/packages/storage/server')
  return openSubsite(await database())
}
