
export type SubsiteStatus = 'draft' | 'published' | 'offline' | 'archived'
export type SubsiteMemberRole = 'owner' | 'editor' | 'analyst'
export type SubsitePlacementResourceKind = 'knowledgeBase' | 'product'

export interface SubsiteSettings {
  description?: string
  logoPath?: string | null
  themeColor?: string | null
  searchTitle?: string | null
  searchDescription?: string | null
  homePageId?: string | null
}

export interface Subsite {
  id: string
  slug: string
  name: string
  ownerId: string
  status: SubsiteStatus
  revision: number
  currentVersionNo: number | null
  settings: SubsiteSettings
  publishedAt: string | null
  archivedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface SubsiteMember {
  subsiteId: string
  userId: string
  role: SubsiteMemberRole
  addedBy: string | null
  createdAt: string
}

export type SubsitePageBlock =
  | { kind: 'text'; text: string }
  | { kind: 'pageLink'; label: string; pageId: string }
  | { kind: 'placement'; placementId: string }

export interface SubsitePage {
  id: string
  subsiteId: string
  key: string
  title: string
  blocks: SubsitePageBlock[]
  sortNo: number
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export type SubsiteNavigationTarget =
  | { kind: 'group' }
  | { kind: 'page'; pageId: string }
  | { kind: 'placement'; placementId: string }

export interface SubsiteNavigationItem {
  id: string
  subsiteId: string
  parentId: string | null
  label: string
  target: SubsiteNavigationTarget
  sortNo: number
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface SubsitePlacement {
  id: string
  subsiteId: string
  label: string
  resourceKind: SubsitePlacementResourceKind
  resourceId: string
  sortNo: number
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface SubsiteVersion {
  id: string
  subsiteId: string
  versionNo: number
  snapshot: Record<string, unknown>
  publishedBy: string | null
  createdAt: string
}

export interface SubsiteAuditRecord {
  id: string
  subsiteId: string
  actorId: string | null
  action: string
  targetType: string
  targetId: string | null
  details: Record<string, unknown>
  occurredAt: string
}

export interface SubsitePageView {
  id: string
  subsiteId: string
  pageId: string | null
  viewerId: string | null
  path: string
  viewedAt: string
}

export interface SubsiteOrderAttribution {
  orderNumber: string
  subsiteId: string
  attributedAt: string
}

export type AtomicWrite<T> = { outcome: 'applied'; row: T } | { outcome: 'conflict' }
