import 'server-only'
import { database } from '@/lib/cms'
import { createD1SubsiteRepository } from './d1-repository'
import { createSubsiteService } from './service'

export async function createApiSubsiteService() {
  return createSubsiteService(createD1SubsiteRepository(await database()))
}
