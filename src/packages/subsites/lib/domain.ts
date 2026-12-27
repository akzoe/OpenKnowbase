import type { SubsiteCommandInput, SubsiteCommandResult } from '@/packages/subsites/lib/repository'
import type {
  Subsite, SubsiteMember, SubsiteNavigationItem, SubsitePage, SubsitePlacement,
} from '@/packages/subsites/lib/types'
import { validateSubsiteDraft } from '@/packages/subsites/lib/subsite-draft'

// A site's editable data fits in one D1 row. Only live items are retained here.
// Published versions and the command history live in separate append-only rows.
export interface SiteState {
  site: Subsite
  members: SubsiteMember[]
  pages: SubsitePage[]
  navigation: SubsiteNavigationItem[]
  placements: SubsitePlacement[]
}

export function snapshot({ site, pages, navigation, placements }: SiteState) {
  return {
    name: site.name,
    revision: site.revision,
    settings: site.settings,
    homePageId: site.settings.homePageId,
    pages: pages.map(({ id, key, title, blocks, sortNo }) => ({ id, key, title, blocks, sort_no: sortNo })),
    navigation: navigation.map(({ id, parentId, label, target, sortNo }) => ({
      id, parent_id: parentId, label, target, sort_no: sortNo,
    })),
    placements: placements.map(({ id, label, resourceKind, resourceId, sortNo }) => ({
      id, label, resource_kind: resourceKind, resource_id: resourceId, sort_no: sortNo,
    })),
  }
}

export type Snapshot = ReturnType<typeof snapshot>

function restore(state: SiteState, saved: Snapshot, now: string) {
  const row = (id: string, sortNo: number) => ({
    id, sortNo, subsiteId: state.site.id, deletedAt: null, createdAt: now, updatedAt: now,
  })
  state.site.name = saved.name
  state.site.settings = saved.settings
  state.pages = saved.pages.map(({ id, key, title, blocks, sort_no }) => ({
    ...row(id, sort_no), key, title, blocks,
  }))
  state.navigation = saved.navigation.map(({ id, parent_id, label, target, sort_no }) => ({
    ...row(id, sort_no), parentId: parent_id, label, target,
  }))
  state.placements = saved.placements.map(({ id, label, resource_kind, resource_id, sort_no }) => ({
    ...row(id, sort_no), label, resourceKind: resource_kind, resourceId: resource_id,
  }))
}

export function validate(state: SiteState, available: Set<string>) {
  const issues: unknown[] = validateSubsiteDraft({ ...state, homePageId: state.site.settings.homePageId ?? null })
  for (const placement of state.placements) {
    if (!available.has(placement.resourceId)) {
      issues.push({ code: 'INVALID_PLACEMENT_RESOURCE', placementId: placement.id })
    }
  }
  return { valid: issues.length === 0, issues }
}

export function validSlug(slug: string) {
  return typeof slug === 'string' && slug.length >= 3 && slug.length <= 63 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)
}

export function newSite(slug: string, name: string, ownerId: string, actorId: string, now: string): SiteState {
  const id = crypto.randomUUID()
  return {
    site: {
      id, slug, name, ownerId, status: 'draft', revision: 0, settings: {},
      currentVersionNo: null, publishedAt: null, archivedAt: null, createdAt: now, updatedAt: now,
    },
    members: [{ subsiteId: id, userId: ownerId, role: 'owner', addedBy: actorId, createdAt: now }],
    pages: [], navigation: [], placements: [],
  }
}

type Target = { status: 'changed'; type: string; id: string; extra: Record<string, unknown> }
type Outcome = Target | Extract<SubsiteCommandResult, { status: 'not_found' | 'rejected' }>

export function rejected(code: string, extra: Record<string, unknown> = {}): Extract<SubsiteCommandResult, { status: 'rejected' }> {
  return { status: 'rejected', code, extra }
}

function missing(code: string): Outcome {
  return { status: 'not_found', code }
}

function changed(type: string, id: string, extra: Record<string, unknown> = {}): Target {
  return { status: 'changed', type, id, extra: type === 'subsite' ? extra : { targetId: id, ...extra } }
}

function navigationSubtree(navigation: SubsiteNavigationItem[], rootId: string) {
  const removed = new Set([rootId])
  if (!navigation.some((item) => item.parentId === rootId)) return removed

  const children = new Map<string, string[]>()
  for (const { id, parentId } of navigation) {
    if (parentId === null) continue
    const siblings = children.get(parentId)
    if (siblings) siblings.push(id)
    else children.set(parentId, [id])
  }
  // Set iteration visits newly added descendants once, even after a reorder or a cycle.
  for (const id of removed) {
    for (const child of children.get(id) ?? []) removed.add(child)
  }
  return removed
}

// Apply to a freshly loaded, isolated copy. Nothing is durable until the revision check commits.
export function applyCommand(
  state: SiteState,
  input: SubsiteCommandInput,
  now: string,
  available: Set<string>,
  saved: Snapshot | null,
): Outcome {
  const { site, members, pages, navigation, placements } = state
  const { action, actorId, payload: data } = input
  const userId = 'userId' in data ? data.userId : ''
  const member = members.find((m) => m.userId === userId)
  const siteTarget = changed('subsite', site.id)
  const row = (items: { sortNo: number }[]) => ({
    id: crypto.randomUUID(), subsiteId: site.id, createdAt: now, updatedAt: now,
    sortNo: (items.at(-1)?.sortNo ?? -1) + 1, deletedAt: null,
  })
  if (site.status === 'archived' && action !== 'restore_archive') return rejected('SITE_ARCHIVED')

  switch (action) {
    case 'create_subsite':
      return changed('subsite', site.id, { subsiteId: site.id, slug: site.slug })
    case 'rename_slug':
    case 'update_settings': {
      if (action === 'rename_slug') {
        if (!validSlug(data.slug)) return rejected('INVALID_INPUT')
        if (site.currentVersionNo !== null) return rejected('SLUG_LOCKED')
        site.slug = data.slug
      }
      if (data.name !== undefined) {
        if (!data.name.trim() || data.name.length > 120) return rejected('INVALID_INPUT')
        site.name = data.name.trim()
      }
      if (action === 'update_settings' && data.settings) {
        site.settings = { ...site.settings, ...data.settings }
      }
      return siteTarget
    }
    case 'add_member':
    case 'update_member_role': {
      const { role } = data
      if (action === 'add_member') {
        if (member) return rejected('ALREADY_MEMBER')
        members.push({ subsiteId: site.id, userId, role, addedBy: actorId, createdAt: now })
      } else {
        if (!member) return missing('MEMBER_NOT_FOUND')
        if (userId === site.ownerId) return rejected('CANNOT_DEMOTE_OWNER')
        member.role = role
      }
      return changed('member', userId)
    }
    case 'remove_member':
      if (!member) return missing('MEMBER_NOT_FOUND')
      if (userId === site.ownerId) return rejected('CANNOT_REMOVE_OWNER')
      state.members = members.filter((m) => m !== member)
      return changed('member', userId)
    case 'transfer_ownership': {
      if (userId === site.ownerId) return rejected('ALREADY_OWNER')
      const previous = members.find((m) => m.userId === site.ownerId)
      if (previous) previous.role = 'editor'
      if (member) member.role = 'owner'
      else members.push({ subsiteId: site.id, userId, role: 'owner', addedBy: actorId, createdAt: now })
      site.ownerId = userId
      return changed('member', userId)
    }
    case 'create_page':
    case 'update_page': {
      const creating = action === 'create_page'
      const page = creating ? { ...row(pages), title: data.title, key: data.key, blocks: [] as SubsitePage['blocks'] }
        : pages.find((p) => p.id === data.pageId)
      if (!page) return missing('PAGE_NOT_FOUND')
      page.title = data.title ?? page.title
      page.key = data.key ?? page.key
      page.blocks = data.blocks ?? page.blocks
      if (!page.title?.trim() || !page.key?.trim() || !Array.isArray(page.blocks)) return rejected('INVALID_INPUT')
      if (pages.some((p) => p !== page && p.key === page.key)) return rejected('PAGE_KEY_TAKEN')
      page.updatedAt = now
      if (creating) pages.push(page)
      return changed('page', page.id, creating ? { id: page.id } : {})
    }
    case 'delete_page':
    case 'set_home_page': {
      if (!pages.some((p) => p.id === data.pageId)) return missing('PAGE_NOT_FOUND')
      if (action === 'set_home_page') site.settings.homePageId = data.pageId
      else {
        if (site.settings.homePageId === data.pageId) return rejected('PAGE_IS_HOME')
        state.pages = pages.filter((p) => p.id !== data.pageId)
      }
      return changed('page', data.pageId)
    }
    case 'create_navigation_item':
    case 'update_navigation_item': {
      const creating = action === 'create_navigation_item'
      const item = creating ? { ...row(navigation), label: data.label, parentId: null, target: data.target }
        : navigation.find((n) => n.id === data.itemId)
      if (!item) return missing('ITEM_NOT_FOUND')
      if (data.parentId !== undefined) item.parentId = data.parentId
      let ancestor = item.parentId
      let byId: Map<string, SubsiteNavigationItem> | undefined
      const visited = new Set<string>([item.id])
      while (ancestor) {
        if (visited.has(ancestor)) return rejected('NAVIGATION_CYCLE')
        visited.add(ancestor)
        const parent = byId ? byId.get(ancestor) : navigation.find((n) => n.id === ancestor)
        if (!parent) return missing('PARENT_NOT_FOUND')
        ancestor = parent.parentId
        // A direct child of a root needs just one lookup. Index only longer paths.
        if (ancestor && !byId) {
          byId = new Map()
          for (const navigationItem of navigation) {
            if (!byId.has(navigationItem.id)) byId.set(navigationItem.id, navigationItem)
          }
        }
      }
      item.label = data.label ?? item.label
      item.target = data.target ?? item.target
      item.updatedAt = now
      if (!item.label?.trim() || !item.target) return rejected('INVALID_INPUT')
      if (creating) navigation.push(item)
      return changed('navigation_item', item.id, creating ? { id: item.id } : {})
    }
    case 'delete_navigation_item': {
      if (!navigation.some((n) => n.id === data.itemId)) return missing('ITEM_NOT_FOUND')
      const removed = navigationSubtree(navigation, data.itemId)
      state.navigation = navigation.filter((n) => !removed.has(n.id))
      return changed('navigation_item', data.itemId)
    }
    case 'create_placement':
    case 'update_placement': {
      const creating = action === 'create_placement'
      const item = creating ? {
        ...row(placements), label: data.label, resourceKind: data.resourceKind, resourceId: data.resourceId,
      } : placements.find((p) => p.id === data.placementId)
      if (!item) return missing('PLACEMENT_NOT_FOUND')
      item.label = data.label ?? item.label
      item.resourceKind = data.resourceKind ?? item.resourceKind
      item.resourceId = data.resourceId ?? item.resourceId
      if (!item.label?.trim() || !['knowledgeBase', 'product'].includes(item.resourceKind)) return rejected('INVALID_INPUT')
      if (!available.has(item.resourceId)) return rejected('INVALID_PLACEMENT_RESOURCE')
      item.updatedAt = now
      if (creating) placements.push(item)
      return changed('placement', item.id, creating ? { id: item.id } : {})
    }
    case 'delete_placement':
      if (!placements.some((p) => p.id === data.placementId)) return missing('PLACEMENT_NOT_FOUND')
      state.placements = placements.filter((p) => p.id !== data.placementId)
      return changed('placement', data.placementId)
    case 'reorder_pages':
    case 'reorder_navigation':
    case 'reorder_placements': {
      const rows = action === 'reorder_pages' ? pages : action === 'reorder_navigation' ? navigation : placements
      const order = new Map(data.ids.map((id, i) => [id, i]))
      if (order.size !== data.ids.length || rows.length !== order.size || rows.some((r) => !order.has(r.id))) {
        return rejected('REORDER_SET_MISMATCH')
      }
      for (const r of rows) {
        r.sortNo = order.get(r.id)!
        r.updatedAt = now
      }
      rows.sort((a, b) => a.sortNo - b.sortNo)
      return siteTarget
    }
    case 'publish': {
      const { valid, issues } = validate(state, available)
      if (!valid) return rejected('DRAFT_INVALID', { issues })
      site.currentVersionNo = (site.currentVersionNo ?? 0) + 1
      site.publishedAt = now
      site.status = 'published'
      return changed('subsite', site.id, { versionNo: site.currentVersionNo })
    }
    case 'restore_version':
      if (!saved) return missing('VERSION_NOT_FOUND')
      restore(state, saved, now)
      return changed('version', String(data.versionNo))
    case 'offline':
      if (site.status !== 'published') return rejected('INVALID_STATE')
      site.status = 'offline'
      return siteTarget
    case 'archive':
      site.status = 'archived'
      site.archivedAt = now
      return siteTarget
    case 'restore_archive':
      if (site.status !== 'archived') return rejected('INVALID_STATE')
      site.status = 'offline'
      site.archivedAt = null
      return siteTarget
    case 'record_order_attribution':
      return changed('order', data.orderNumber)
    default:
      return rejected('INVALID_INPUT')
  }
}
