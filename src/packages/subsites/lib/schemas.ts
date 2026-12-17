import type { Action } from './actions'
import { z } from 'zod'

// Site-owned records retain UUIDs. Platform records use Payload's positive numeric IDs.
export const uuid = z.uuid()
export const platformId = z.union([z.int().positive(), z.string().regex(/^[1-9]\d{0,15}$/)])
  .refine((value) => Number.isSafeInteger(Number(value))).transform(String)
const key = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
export const slug = key.min(3).max(63)
const name = z.string().trim().min(1).max(120)
const description = z.string().trim().max(500)
const revision = z.int().nonnegative()
const idempotencyKey = z.string().min(1).max(128).regex(/^[A-Za-z0-9._-]+$/).optional()
const role = z.enum(['editor', 'analyst'])
const command = z.strictObject({ revision, idempotencyKey })
const optionalRevision = command.partial()
const reorder = command.extend({
  ids: z.array(uuid).max(500).refine((ids) => new Set(ids).size === ids.length),
})

export const pagination = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
})
export const create = z.strictObject({ name, slug, ownerId: platformId, idempotencyKey })
export const identity = command.extend({ slug })
export const pageView = z.strictObject({
  pageId: uuid.nullable().default(null),
  path: z.string().trim().min(1).max(2048).regex(/^\/(?![/\\])/),
})

const page = z.strictObject({
  key: key.max(80),
  title: name,
  blocks: z.array(z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('text'), text: z.string().trim().min(1).max(10_000) }),
    z.strictObject({ kind: z.literal('pageLink'), label: name, pageId: uuid }),
    z.strictObject({ kind: z.literal('placement'), placementId: uuid }),
  ])).max(100),
})
const navigation = z.strictObject({
  label: name,
  parentId: uuid.nullable(),
  target: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('group') }),
    z.strictObject({ kind: z.literal('page'), pageId: uuid }),
    z.strictObject({ kind: z.literal('placement'), placementId: uuid }),
  ]),
})
const placement = z.strictObject({
  label: name,
  resource: z.strictObject({ kind: z.enum(['knowledgeBase', 'product']), resourceId: platformId }),
})

function hasChanges(fields: object) {
  return Object.keys(fields).some((key) => key !== 'revision' && key !== 'idempotencyKey')
}

const settingsFields = {
  description: description.optional(),
  logoPath: z.string().max(512).regex(/^\/(?!\/)[a-zA-Z0-9/_-]*$/).nullable().optional(),
  themeColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  searchTitle: name.nullable().optional(),
  searchDescription: description.nullable().optional(),
}
const config = command.extend({
  name: name.optional(),
  ...settingsFields,
}).refine(hasChanges).transform(({ name, revision, idempotencyKey, ...settings }) => ({
  revision, idempotencyKey,
  ...(name === undefined ? {} : { name }),
  ...(Object.keys(settings).length ? { settings } : {}),
}))

type CommandBody = { revision?: number; idempotencyKey?: string } & Record<string, unknown>
type Endpoint = {
  action: Action
  schema: z.ZodType<CommandBody>
  target?: 'userId' | 'pageId' | 'itemId' | 'placementId'
  created?: boolean
}

// Only these method/path pairs can invoke a service command. Target IDs come from the URL.
export const commands = new Map<string, Endpoint>([
  ['PATCH config', { action: 'update_settings', schema: config }],
  ['POST ownership', { action: 'transfer_ownership', schema: optionalRevision.extend({ userId: platformId }) }],
  ['POST members', { action: 'add_member', schema: optionalRevision.extend({ userId: platformId, role }), created: true }],
  ['PATCH members/:id', { action: 'update_member_role', schema: optionalRevision.extend({ role }), target: 'userId' }],
  ['DELETE members/:id', { action: 'remove_member', schema: optionalRevision, target: 'userId' }],
  ['POST publish', { action: 'publish', schema: command }],
  ['POST offline', { action: 'offline', schema: command }],
  ['POST archive', { action: 'archive', schema: command }],
  ['POST restore', { action: 'restore_archive', schema: command }],
  ['POST restore-version', { action: 'restore_version', schema: command.extend({ versionNo: z.int().positive() }) }],
  ['POST pages', { action: 'create_page', schema: optionalRevision.extend({ ...page.shape, blocks: page.shape.blocks.default([]) }), created: true }],
  ['PATCH pages/:id', { action: 'update_page', schema: command.extend(page.partial().shape).refine(hasChanges), target: 'pageId' }],
  ['DELETE pages/:id', { action: 'delete_page', schema: optionalRevision, target: 'pageId' }],
  ['POST pages/home', { action: 'set_home_page', schema: command.extend({ pageId: uuid }) }],
  ['POST pages/reorder', { action: 'reorder_pages', schema: reorder }],
  ['POST navigation', { action: 'create_navigation_item', schema: optionalRevision.extend({ ...navigation.shape, parentId: uuid.nullable().default(null) }), created: true }],
  ['PATCH navigation/:id', { action: 'update_navigation_item', schema: command.extend(navigation.partial().shape).refine(hasChanges), target: 'itemId' }],
  ['DELETE navigation/:id', { action: 'delete_navigation_item', schema: optionalRevision, target: 'itemId' }],
  ['POST navigation/reorder', { action: 'reorder_navigation', schema: reorder }],
  ['POST placements', {
    action: 'create_placement', created: true,
    schema: optionalRevision.extend(placement.shape).transform(({ resource, ...rest }) => ({
      ...rest, resourceKind: resource.kind, resourceId: resource.resourceId,
    })),
  }],
  ['PATCH placements/:id', {
    action: 'update_placement', target: 'placementId',
    schema: command.extend(placement.partial().shape).refine(hasChanges).transform(({ resource, ...rest }) => ({
      ...rest, ...(resource ? { resourceKind: resource.kind, resourceId: resource.resourceId } : {}),
    })),
  }],
  ['DELETE placements/:id', { action: 'delete_placement', schema: optionalRevision, target: 'placementId' }],
  ['POST placements/reorder', { action: 'reorder_placements', schema: reorder }],
])

// Normalized commands also enter from the service, without an HTTP request.
// Scope comes from the path. A target ID is required only for the matching operation.
const site = z.strictObject({ subsiteId: uuid })
const ordered = site.extend({ ids: reorder.shape.ids })
const membership = site.extend({ userId: platformId })
const resource = site.extend({
  label: name, resourceKind: placement.shape.resource.shape.kind, resourceId: platformId,
})
const payloads = {
  update_settings: site.extend({
    name: name.optional(), settings: z.strictObject(settingsFields).optional(),
  }).refine(value => !!value.name || !!value.settings),
  rename_slug: site.extend({ name: name.optional(), slug }),
  transfer_ownership: membership,
  add_member: membership.extend({ role }),
  update_member_role: membership.extend({ role }),
  remove_member: membership,
  create_page: site.extend({ ...page.shape, blocks: page.shape.blocks.optional() }),
  update_page: site.extend({ ...page.partial().shape, pageId: uuid }),
  delete_page: site.extend({ pageId: uuid }),
  set_home_page: site.extend({ pageId: uuid }),
  reorder_pages: ordered,
  create_navigation_item: site.extend({ ...navigation.shape, parentId: uuid.nullable().optional() }),
  update_navigation_item: site.extend({ ...navigation.partial().shape, itemId: uuid }),
  delete_navigation_item: site.extend({ itemId: uuid }),
  reorder_navigation: ordered,
  create_placement: resource,
  update_placement: resource.partial({ label: true, resourceKind: true, resourceId: true })
    .extend({ placementId: uuid }).refine(value => !!value.resourceId === !!value.resourceKind),
  delete_placement: site.extend({ placementId: uuid }),
  reorder_placements: ordered,
  restore_version: site.extend({ versionNo: z.int().positive() }),
  publish: site, offline: site, archive: site, restore_archive: site,
  record_order_attribution: site.extend({ orderNumber: z.string().regex(/^[\w.-]{1,128}$/) }),
} satisfies Record<Action, z.ZodType>

type ManagementCommand = {
  [K in Action]: { action: K; payload: z.output<typeof payloads[K]> }
}[Action]

export type Mutation = ManagementCommand | {
  action: 'create_subsite'
  payload: Pick<z.output<typeof create>, 'slug' | 'ownerId' | 'name'>
}

export function parseMutation(action: Action, value: unknown): ManagementCommand | null {
  if (!Object.hasOwn(payloads, action)) return null
  const result = payloads[action].safeParse(value)
  // TS loses the correlation when indexing a map with a union of keys.
  return result.success ? { action, payload: result.data } as ManagementCommand : null
}
