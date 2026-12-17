const content = [
    'update_settings', 'create_page', 'update_page', 'delete_page', 'reorder_pages',
    'set_home_page', 'create_navigation_item', 'update_navigation_item',
    'delete_navigation_item', 'reorder_navigation', 'create_placement',
    'update_placement', 'delete_placement', 'reorder_placements', 'restore_version',
    'record_order_attribution',
] as const

const owner = [
    'publish', 'offline', 'archive', 'restore_archive',
    'add_member', 'update_member_role', 'remove_member', 'transfer_ownership', 'rename_slug',
] as const

export type Action = typeof content[number] | typeof owner[number]
export const contentActions = new Set<Action>(content)
export const ownerActions = new Set<Action>(owner)
