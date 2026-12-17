import { parseMutation } from './schemas'
import { contentActions, ownerActions, type Action } from './actions'
import type {
  Pagination,
  SubsiteCommandInput,
  SubsiteCommandResult,
  SubsiteRepository,
} from '@/packages/subsites/lib/repository'
import type { Subsite, SubsiteMemberRole } from '@/packages/subsites/lib/types'

export type ServiceFailureCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_FAILED'
  | 'INTERNAL_ERROR'

export type ServiceResult<T> =
  | { ok: true; data: T; replayed?: boolean }
  | { ok: false; code: ServiceFailureCode; message: string; details?: Record<string, unknown> }

function failure<T>(code: ServiceFailureCode, message: string, details?: Record<string, unknown>): ServiceResult<T> {
  return { ok: false, code, message, details }
}

function success<T>(data: T, replayed?: boolean): ServiceResult<T> {
  return { ok: true, data, ...(replayed ? { replayed: true } : {}) }
}

export interface Actor {
  userId: string
}

export interface SubsiteContext {
  subsite: Subsite
  isAdmin: boolean
  role: SubsiteMemberRole | null
}

const REJECTED_MESSAGES: Record<string, string> = {
  FORBIDDEN: 'You do not have permission to perform this action',
  OWNER_ROLE_RESERVED: 'Transfer ownership to assign the owner role',
  USER_NOT_FOUND: 'The user does not exist',
  OWNER_NOT_FOUND: 'The owner does not exist',
  ALREADY_MEMBER: 'The user is already a member',
  CANNOT_DEMOTE_OWNER: 'You cannot demote the owner. Transfer ownership first.',
  CANNOT_REMOVE_OWNER: 'You cannot remove the owner. Transfer ownership first.',
  ALREADY_OWNER: 'The user already owns this site',
  SLUG_TAKEN: 'The slug is already taken',
  PAGE_KEY_TAKEN: 'The page key is already taken',
  PAGE_IS_HOME: 'The home page cannot be deleted',
  NAVIGATION_CYCLE: 'The navigation item cannot become its own ancestor',
  REORDER_SET_MISMATCH: 'Include each live row exactly once in the new order',
  INVALID_PLACEMENT_RESOURCE: 'The placement resource does not exist or is not published',
  INVALID_STATE: 'The current subsite status prevents this action',
  SITE_ARCHIVED: 'The subsite is archived',
  SLUG_LOCKED: 'A published subsite cannot change its slug',
  INVALID_INPUT: 'Invalid command input',
  SITE_TOO_LARGE: 'The draft exceeds the subsite storage limit',
  DRAFT_INVALID: 'Fix the draft validation errors before publishing',
}

function conflictMessage(code: string): string {
  return code === 'IDEMPOTENCY_CONFLICT'
    ? 'A different request already used this idempotency key'
    : 'The subsite revision does not match. Reload and try again.'
}

function mapCommandResult<T>(
  result: SubsiteCommandResult,
  build: (result: Extract<SubsiteCommandResult, { status: 'ok' | 'replayed' }>) => T,
): ServiceResult<T> {
  if (result.status === 'ok' || result.status === 'replayed') {
    return success(build(result), result.status === 'replayed')
  }
  if (result.status === 'conflict') {
    return failure('CONFLICT', conflictMessage(result.code), result.revision === undefined ? { reason: result.code } : { reason: result.code, revision: result.revision })
  }
  if (result.status === 'not_found') {
    return failure('NOT_FOUND', 'The target does not exist', { reason: result.code })
  }
  if (result.status === 'rejected') {
    const message = REJECTED_MESSAGES[result.code] ?? 'The operation was rejected'
    if (result.code === 'FORBIDDEN') return failure('FORBIDDEN', message)
    if (result.code === 'DRAFT_INVALID' || result.code === 'INVALID_INPUT' || result.code === 'SITE_TOO_LARGE') {
      return failure('VALIDATION_FAILED', message, { issues: result.extra.issues })
    }
    return failure('CONFLICT', message, { reason: result.code })
  }
  return failure('INTERNAL_ERROR', 'The write could not be completed', { reason: result.code })
}

export interface SubsiteService {
  createSubsite(actor: Actor, input: { name: string; slug: string; ownerId: string; idempotencyKey?: string }): Promise<ServiceResult<{ subsiteId: string; revision: number; slug: string }>>
  listSubsites(actor: Actor, pagination: Pagination): Promise<ServiceResult<{ rows: Subsite[]; total: number }>>
  loadContext(actor: Actor, subsiteId: string): Promise<ServiceResult<SubsiteContext>>
  listMembers(actor: Actor, subsiteId: string, pagination: Pagination): Promise<ServiceResult<{ rows: import('@/packages/subsites/lib/types').SubsiteMember[]; total: number }>>
  listPages(actor: Actor, subsiteId: string, pagination: Pagination): Promise<ServiceResult<{ rows: import('@/packages/subsites/lib/types').SubsitePage[]; total: number }>>
  getPage(actor: Actor, subsiteId: string, pageId: string): Promise<ServiceResult<import('@/packages/subsites/lib/types').SubsitePage>>
  listNavigation(actor: Actor, subsiteId: string, pagination: Pagination): Promise<ServiceResult<{ rows: import('@/packages/subsites/lib/types').SubsiteNavigationItem[]; total: number }>>
  getNavigationItem(actor: Actor, subsiteId: string, itemId: string): Promise<ServiceResult<import('@/packages/subsites/lib/types').SubsiteNavigationItem>>
  listPlacements(actor: Actor, subsiteId: string, pagination: Pagination): Promise<ServiceResult<{ rows: import('@/packages/subsites/lib/types').SubsitePlacement[]; total: number }>>
  getPlacement(actor: Actor, subsiteId: string, placementId: string): Promise<ServiceResult<import('@/packages/subsites/lib/types').SubsitePlacement>>
  listVersions(actor: Actor, subsiteId: string, pagination: Pagination): Promise<ServiceResult<{ rows: import('@/packages/subsites/lib/types').SubsiteVersion[]; total: number }>>
  getVersion(actor: Actor, subsiteId: string, versionNo: number): Promise<ServiceResult<import('@/packages/subsites/lib/types').SubsiteVersion>>
  listAudit(actor: Actor, subsiteId: string, pagination: Pagination): Promise<ServiceResult<{ rows: import('@/packages/subsites/lib/types').SubsiteAuditRecord[]; total: number }>>
  updateSettings(actor: Actor, subsiteId: string, input: { revision: number; settings: Record<string, unknown>; idempotencyKey?: string }): Promise<ServiceResult<{ revision: number }>>
  updateIdentity(actor: Actor, subsiteId: string, input: { revision: number; name?: string; slug?: string; idempotencyKey?: string }): Promise<ServiceResult<{ revision: number }>>
  command(actor: Actor, input: Pick<SubsiteCommandInput, 'idempotencyKey' | 'expectedRevision'> & { action: Action; payload: Record<string, unknown> }): Promise<ServiceResult<{ revision: number; extra: Record<string, unknown> }>>
  validateDraft(actor: Actor, subsiteId: string): Promise<ServiceResult<{ valid: boolean; issues: unknown[] }>>
  readPublic(slug: string): Promise<ServiceResult<{ subsite: Record<string, unknown>; snapshot: Record<string, unknown>; versionNo: number }>>
  recordPageView(input: { slug: string; pageId: string | null; viewerId: string | null; path: string }): Promise<ServiceResult<{ recorded: boolean }>>
  analytics(actor: Actor, subsiteId: string): Promise<ServiceResult<Record<string, unknown>>>
  listAttributedOrders(actor: Actor, subsiteId: string, pagination: Pagination): Promise<ServiceResult<{ rows: Record<string, unknown>[]; total: number }>>
  getAttributedOrder(actor: Actor, subsiteId: string, orderNumber: string): Promise<ServiceResult<Record<string, unknown>>>
}

export function createSubsiteService(repository: SubsiteRepository): SubsiteService {
  async function loadContext(actor: Actor, subsiteId: string): Promise<ServiceResult<SubsiteContext>> {
    const subsite = await repository.getSubsite(subsiteId)
    if (!subsite) return failure('NOT_FOUND', 'Subsite not found')
    const isAdmin = await repository.isPlatformAdmin(actor.userId)
    if (isAdmin === null) return failure('UNAUTHORIZED', 'An active account is required')
    if (isAdmin) return success({ subsite, isAdmin: true, role: 'owner' })
    if (subsite.ownerId === actor.userId) return success({ subsite, isAdmin: false, role: 'owner' })
    const role = await repository.getMemberRole(subsiteId, actor.userId)
    if (!role) return failure('NOT_FOUND', 'Subsite not found')
    return success({ subsite, isAdmin: false, role })
  }

  async function requireMemberRead(actor: Actor, subsiteId: string): Promise<{ context: SubsiteContext } | { error: ServiceResult<never> }> {
    const loaded = await loadContext(actor, subsiteId)
    if (!loaded.ok) return { error: loaded as ServiceResult<never> }
    if (!loaded.data.isAdmin && loaded.data.role === null) {
      return { error: failure('NOT_FOUND', 'Subsite not found') }
    }
    return { context: loaded.data }
  }

  async function requireWriteAccess(actor: Actor, action: Action, subsiteId: string): Promise<{ context: SubsiteContext } | { error: ServiceResult<never> }> {
    const loaded = await loadContext(actor, subsiteId)
    if (!loaded.ok) return { error: loaded as ServiceResult<never> }
    const { isAdmin, role } = loaded.data
    if (isAdmin) return { context: loaded.data }
    if (contentActions.has(action)) {
      if (role === 'owner' || role === 'editor') return { context: loaded.data }
    } else if (ownerActions.has(action)) {
      if (role === 'owner') return { context: loaded.data }
    } else {
      return { error: failure('VALIDATION_FAILED', 'Unknown action') }
    }
    if (role === null) return { error: failure('NOT_FOUND', 'Subsite not found') }
    return { error: failure('FORBIDDEN', 'You do not have permission to perform this action') }
  }

  async function execute(actor: Actor, action: Action, input: { payload: Record<string, unknown>; expectedRevision?: number; idempotencyKey?: string }): Promise<ServiceResult<{ revision: number; extra: Record<string, unknown> }>> {
    if (input.idempotencyKey !== undefined && !/^[A-Za-z0-9._-]{1,128}$/.test(input.idempotencyKey)) {
      return failure('VALIDATION_FAILED', 'Invalid idempotency key')
    }
    const mutation = parseMutation(action, input.payload)
    if (!mutation) return failure('VALIDATION_FAILED', 'Invalid command parameters')
    const { subsiteId } = mutation.payload
    const access = await requireWriteAccess(actor, action, subsiteId)
    if ('error' in access) return access.error
    const result = await repository.executeCommand({ ...input, actorId: actor.userId, ...mutation })
    return mapCommandResult(result, (ok) => ({ revision: ok.revision, extra: ok.extra }))
  }

  return {
    async createSubsite(actor, input) {
      if (!/^[A-Za-z0-9._-]{1,128}$/.test(input.idempotencyKey ?? 'x')) {
        return failure('VALIDATION_FAILED', 'Invalid idempotency key')
      }
      if (!(await repository.isPlatformAdmin(actor.userId)) && input.ownerId !== actor.userId) {
        return failure('FORBIDDEN', 'You can only create sites you own')
      }
      const result = await repository.executeCommand({
        actorId: actor.userId,
        action: 'create_subsite',
        payload: { slug: input.slug, name: input.name, ownerId: input.ownerId },
        idempotencyKey: input.idempotencyKey,
      })
      return mapCommandResult(result, (ok) => ({
        subsiteId: String(ok.extra.subsiteId),
        revision: ok.revision,
        slug: String(ok.extra.slug),
      }))
    },

    async listSubsites(actor, pagination) {
      const isAdmin = await repository.isPlatformAdmin(actor.userId)
      if (isAdmin === null) return failure('UNAUTHORIZED', 'An active account is required')
      if (isAdmin) {
        return success(await repository.listAllSubsites(pagination))
      }
      return success(await repository.listSubsitesForUser(actor.userId, pagination))
    },

    loadContext,

    async listMembers(actor, subsiteId, pagination) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      return success(await repository.listMembers(subsiteId, pagination))
    },

    async listPages(actor, subsiteId, pagination) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      return success(await repository.listPages(subsiteId, pagination))
    },

    async getPage(actor, subsiteId, pageId) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      const page = await repository.getPage(subsiteId, pageId)
      if (!page) return failure('NOT_FOUND', 'Page not found')
      return success(page)
    },

    async listNavigation(actor, subsiteId, pagination) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      return success(await repository.listNavigationItems(subsiteId, pagination))
    },

    async getNavigationItem(actor, subsiteId, itemId) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      const item = await repository.getNavigationItem(subsiteId, itemId)
      if (!item) return failure('NOT_FOUND', 'Navigation item not found')
      return success(item)
    },

    async listPlacements(actor, subsiteId, pagination) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      return success(await repository.listPlacements(subsiteId, pagination))
    },

    async getPlacement(actor, subsiteId, placementId) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      const placement = await repository.getPlacement(subsiteId, placementId)
      if (!placement) return failure('NOT_FOUND', 'Placement not found')
      return success(placement)
    },

    async listVersions(actor, subsiteId, pagination) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      return success(await repository.listVersions(subsiteId, pagination))
    },

    async getVersion(actor, subsiteId, versionNo) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      const version = await repository.getVersion(subsiteId, versionNo)
      if (!version) return failure('NOT_FOUND', 'Version not found')
      return success(version)
    },

    async listAudit(actor, subsiteId, pagination) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      return success(await repository.listAuditRecords(subsiteId, pagination))
    },

    async updateSettings(actor, subsiteId, input) {
      const outcome = await execute(actor, 'update_settings', {
        payload: { subsiteId, settings: input.settings },
        expectedRevision: input.revision,
        idempotencyKey: input.idempotencyKey,
      })
      if (!outcome.ok) return outcome
      return success({ revision: outcome.data.revision }, outcome.replayed)
    },

    async updateIdentity(actor, subsiteId, input) {
      // Changing name and slug together must commit as a single revision.
      const action = input.slug === undefined ? 'update_settings' : 'rename_slug'
      const outcome = await execute(actor, action, {
        payload: { subsiteId, name: input.name, ...(input.slug === undefined ? {} : { slug: input.slug }) },
        expectedRevision: input.revision,
        idempotencyKey: input.idempotencyKey,
      })
      if (!outcome.ok) return outcome
      return success({ revision: outcome.data.revision }, outcome.replayed)
    },

    command(actor, input) {
      return execute(actor, input.action, input)
    },

    async validateDraft(actor, subsiteId) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      return success(await repository.validateDraft(subsiteId))
    },

    async readPublic(slug) {
      const subsite = await repository.getSubsiteBySlug(slug)
      if (!subsite || subsite.status !== 'published') {
        return failure('NOT_FOUND', 'Subsite not found')
      }
      if (subsite.currentVersionNo === null) {
        return failure('NOT_FOUND', 'Subsite not found')
      }
      const version = await repository.getVersion(subsite.id, subsite.currentVersionNo)
      if (!version) return failure('NOT_FOUND', 'Subsite not found')
      return success({
        subsite: {
          id: subsite.id,
          slug: subsite.slug,
          name: version.snapshot.name,
          revision: version.snapshot.revision,
        },
        snapshot: version.snapshot,
        versionNo: version.versionNo,
      })
    },

    async recordPageView(input) {
      const subsite = await repository.getSubsiteBySlug(input.slug)
      if (!subsite || subsite.status !== 'published') {
        return failure('NOT_FOUND', 'Subsite not found')
      }
      if (input.pageId !== null) {
        const version = subsite.currentVersionNo === null
          ? null
          : await repository.getVersion(subsite.id, subsite.currentVersionNo)
        const snapshotPages = (version?.snapshot?.pages ?? []) as Array<{ id: string }>
        if (!snapshotPages.some((page) => page.id === input.pageId)) {
          return failure('VALIDATION_FAILED', 'Unknown page for this subsite')
        }
      }
      await repository.insertPageView({
        subsiteId: subsite.id,
        pageId: input.pageId,
        viewerId: input.viewerId,
        path: input.path,
      })
      return success({ recorded: true })
    },

    async analytics(actor, subsiteId) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
      return success({ windowDays: 30, ...(await repository.analytics(subsiteId, since)) })
    },

    async listAttributedOrders(actor, subsiteId, pagination) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      const attributions = await repository.listOrderAttributions(subsiteId, pagination)
      const orders = await repository.getProductOrders(attributions.rows.map((row) => row.orderNumber))
      const byNumber = new Map(orders.map((order) => [order.orderNumber, order]))
      return success({
        rows: attributions.rows.map((attribution) => ({
          orderNumber: attribution.orderNumber,
          attributedAt: attribution.attributedAt,
          order: byNumber.get(attribution.orderNumber) ?? null,
        })),
        total: attributions.total,
      })
    },

    async getAttributedOrder(actor, subsiteId, orderNumber) {
      const access = await requireMemberRead(actor, subsiteId)
      if ('error' in access) return access.error
      const attribution = await repository.getOrderAttribution(subsiteId, orderNumber)
      if (!attribution) return failure('NOT_FOUND', 'Attributed order not found')
      const [order] = await repository.getProductOrders([orderNumber])
      return success({
        orderNumber: attribution.orderNumber,
        attributedAt: attribution.attributedAt,
        order: order ?? null,
      })
    },
  }
}
