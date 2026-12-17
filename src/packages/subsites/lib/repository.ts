import type { Mutation } from './schemas'
import type {
  Subsite,
  SubsiteAuditRecord,
  SubsiteMember,
  SubsiteMemberRole,
  SubsiteNavigationItem,
  SubsiteOrderAttribution,
  SubsitePage,
  SubsitePlacement,
  SubsiteVersion,
} from '@/packages/subsites/lib/types'

export interface Pagination {
  page: number
  limit: number
}

export type SubsiteCommandInput = Mutation & {
  actorId: string
  expectedRevision?: number
  idempotencyKey?: string
}

export type SubsiteCommandResult =
  | { status: 'ok'; revision: number; extra: Record<string, unknown> }
  | { status: 'replayed'; revision: number; extra: Record<string, unknown> }
  | { status: 'conflict'; code: string; revision?: number }
  | { status: 'rejected'; code: string; extra: Record<string, unknown> }
  | { status: 'not_found'; code: string }
  | { status: 'error'; code: string }

export interface SubsiteWriteRepository {
  executeCommand(input: SubsiteCommandInput): Promise<SubsiteCommandResult>
}

export interface SubsiteReadRepository {
  getSubsite(id: string): Promise<Subsite | null>
  getSubsiteBySlug(slug: string): Promise<Subsite | null>
  validateDraft(subsiteId: string): Promise<{ valid: boolean; issues: unknown[] }>
  listSubsitesForUser(userId: string, pagination: Pagination): Promise<{ rows: Subsite[]; total: number }>
  listAllSubsites(pagination: Pagination): Promise<{ rows: Subsite[]; total: number }>

  // A missing or disabled platform account has no subsite permissions.
  isPlatformAdmin(userId: string): Promise<boolean | null>
  getMemberRole(subsiteId: string, userId: string): Promise<SubsiteMemberRole | null>
  listMembers(subsiteId: string, pagination: Pagination): Promise<{ rows: SubsiteMember[]; total: number }>

  listPages(subsiteId: string, pagination: Pagination): Promise<{ rows: SubsitePage[]; total: number }>
  getPage(subsiteId: string, pageId: string): Promise<SubsitePage | null>

  listNavigationItems(subsiteId: string, pagination: Pagination): Promise<{ rows: SubsiteNavigationItem[]; total: number }>
  getNavigationItem(subsiteId: string, itemId: string): Promise<SubsiteNavigationItem | null>

  listPlacements(subsiteId: string, pagination: Pagination): Promise<{ rows: SubsitePlacement[]; total: number }>
  getPlacement(subsiteId: string, placementId: string): Promise<SubsitePlacement | null>

  listVersions(subsiteId: string, pagination: Pagination): Promise<{ rows: SubsiteVersion[]; total: number }>
  getVersion(subsiteId: string, versionNo: number): Promise<SubsiteVersion | null>

  listAuditRecords(subsiteId: string, pagination: Pagination): Promise<{ rows: SubsiteAuditRecord[]; total: number }>

  insertPageView(input: { subsiteId: string; pageId: string | null; viewerId: string | null; path: string }): Promise<void>
  analytics(subsiteId: string, sinceIso: string): Promise<Record<string, unknown>>

  listOrderAttributions(subsiteId: string, pagination: Pagination): Promise<{ rows: SubsiteOrderAttribution[]; total: number }>
  getOrderAttribution(subsiteId: string, orderNumber: string): Promise<SubsiteOrderAttribution | null>
  getProductOrders(orderNumbers: string[]): Promise<Array<{
    orderNumber: string
    readerId: string
    status: string
    createdAt: string
    expiresAt: string | null
  }>>
}

export type SubsiteRepository = SubsiteReadRepository & SubsiteWriteRepository
