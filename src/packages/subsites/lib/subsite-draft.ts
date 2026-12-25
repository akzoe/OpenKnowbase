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

type NavigationNode = {
  item: SubsiteDraftReferences['navigation'][number]
  children: NavigationNode[]
  rooted: boolean
}

function indexNavigation(navigation: SubsiteDraftReferences['navigation']) {
  const byId = new Map<string, NavigationNode>()
  const nodes = navigation.map((item) => {
    const node: NavigationNode = { item, children: [], rooted: false }
    byId.set(item.id, node)
    return node
  })
  const stack: NavigationNode[] = []
  for (const node of nodes) {
    const { parentId } = node.item
    const parent = parentId === null ? undefined : byId.get(parentId)
    if (parent) parent.children.push(node)
    else stack.push(node)
  }

  // Walk down from null or missing parents. Unreached items include both cycles and
  // every tail leading into one. Only duplicate IDs can repeat on a rooted path:
  // parent lookups use the last row, but each row starts with its own ID visited.
  const path = byId.size === nodes.length ? undefined : new Set<string>()
  while (stack.length) {
    const node = stack.pop()!
    const { id } = node.item
    if (node.rooted) {
      path?.delete(id)
      continue
    }
    if (path?.has(id)) continue
    node.rooted = true
    if (path && node.children.length) {
      path.add(id)
      stack.push(node) // Leave this path after its children.
    }
    for (const child of node.children) stack.push(child)
  }
  return { nodes, byId }
}

export function validateSubsiteDraft(draft: SubsiteDraftReferences): SubsiteDraftIssue[] {
  const issues: SubsiteDraftIssue[] = []
  const pageIds = new Set(draft.pages.map(({ id }) => id))
  const placementIds = new Set(draft.placements.map(({ id }) => id))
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

  const { nodes, byId } = indexNavigation(draft.navigation)
  for (const { item, rooted } of nodes) {
    const { id, parentId, target } = item
    if (target.kind === 'page' && !pageIds.has(target.pageId)) {
      issues.push({ code: 'MISSING_PAGE', sourceId: id, targetId: target.pageId })
    }
    if (target.kind === 'placement' && !placementIds.has(target.placementId)) {
      issues.push({ code: 'MISSING_PLACEMENT', sourceId: id, targetId: target.placementId })
    }
    if (parentId !== null && !byId.has(parentId)) {
      issues.push({ code: 'MISSING_NAVIGATION_PARENT', itemId: id })
    }
    if (!rooted) issues.push({ code: 'NAVIGATION_CYCLE', itemId: id })
  }

  return issues
}
