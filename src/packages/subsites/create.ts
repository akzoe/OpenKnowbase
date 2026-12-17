import 'server-only'
import { createD1SubsiteRepository } from '@/packages/subsites/lib/d1-repository'
import { createSubsiteService } from '@/packages/subsites/lib/service'

export async function createApiSubsiteService() {
  const { database } = await import('@/packages/storage/server')
  return openSubsite(await database())
}

export function openSubsite(db: D1Database) {
  return createSubsiteService(createD1SubsiteRepository(db))
}

export type { ServiceResult, SubsiteService } from './lib/service'
export type { Action } from './lib/actions'
