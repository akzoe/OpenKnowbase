type PageBlock =
  | { kind: 'text' }
  | { kind: 'pageLink'; pageId: string }
  | { kind: 'placement'; placementId: string }

type NavigationTarget =
  | { kind: 'group' }
  | { kind: 'page'; pageId: string }
  | { kind: 'placement'; placementId: string }

export interface SubsiteDraftReferences {
  homePageId: string | null
  pages: readonly { id: string; key: string; blocks: readonly PageBlock[] }[]
  placements: readonly { id: string }[]
  navigation: readonly { id: string; parentId: string | null; target: NavigationTarget }[]
}

export type SubsiteDraftIssue =
  | { code: 'MISSING_HOME_PAGE' }
  | { code: 'DUPLICATE_PAGE_KEY'; pageId: string }
  | { code: 'MISSING_PAGE' | 'MISSING_PLACEMENT'; sourceId: string; targetId: string }
  | { code: 'MISSING_NAVIGATION_PARENT' | 'NAVIGATION_CYCLE'; itemId: string }

export function validateSubsiteDraft(draft: SubsiteDraftReferences): SubsiteDraftIssue[] {
  const issues: SubsiteDraftIssue[] = []
  const pageIds = new Set(draft.pages.map(({ id }) => id))
  const placementIds = new Set(draft.placements.map(({ id }) => id))
  const navigationParents = new Map(draft.navigation.map(({ id, parentId }) => [id, parentId]))
  const pageKeys = new Set<string>()

  if (draft.homePageId === null || !pageIds.has(draft.homePageId)) {
    issues.push({ code: 'MISSING_HOME_PAGE' })
  }

  for (const page of draft.pages) {
    if (pageKeys.has(page.key)) issues.push({ code: 'DUPLICATE_PAGE_KEY', pageId: page.id })
    pageKeys.add(page.key)

    for (const block of page.blocks) {
      if (block.kind === 'pageLink' && !pageIds.has(block.pageId)) {
        issues.push({ code: 'MISSING_PAGE', sourceId: page.id, targetId: block.pageId })
      }
      if (block.kind === 'placement' && !placementIds.has(block.placementId)) {
        issues.push({ code: 'MISSING_PLACEMENT', sourceId: page.id, targetId: block.placementId })
      }
    }
  }

  for (const { id, parentId, target } of draft.navigation) {
    if (target.kind === 'page' && !pageIds.has(target.pageId)) {
      issues.push({ code: 'MISSING_PAGE', sourceId: id, targetId: target.pageId })
    }
    if (target.kind === 'placement' && !placementIds.has(target.placementId)) {
      issues.push({ code: 'MISSING_PLACEMENT', sourceId: id, targetId: target.placementId })
    }
    if (parentId !== null && !navigationParents.has(parentId)) {
      issues.push({ code: 'MISSING_NAVIGATION_PARENT', itemId: id })
    }

    const visited = new Set([id])
    let ancestor = parentId
    while (ancestor !== null) {
      if (visited.has(ancestor)) {
        issues.push({ code: 'NAVIGATION_CYCLE', itemId: id })
        break
      }
      visited.add(ancestor)
      ancestor = navigationParents.get(ancestor) ?? null
    }
  }

  return issues
}
