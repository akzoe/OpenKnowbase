import 'server-only'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { orderResponse } from '@/packages/http/responses'
import { categoriesRequest, reportsRequest } from '@/packages/operations/moderation'
import { viewer } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'
import { OrderError, refundOrder, sandboxEnabled } from '@/packages/payments/orders'
import { sameOrigin } from '@/packages/http/origin'

type Resource = 'users' | 'kbs' | 'orders'
type Row = Record<string, string | number | null>

const positiveInt = z.string().regex(/^\d+$/).transform(Number).pipe(z.int().positive())
const params = z.object({
  page: positiveInt.pipe(z.int().max(100_000)).default(1),
  pageSize: positiveInt.pipe(z.int().max(500)).default(20),
  search: z.string().trim().max(100).default(''),
})

const kbStatus = `CASE WHEN archived_at IS NOT NULL THEN 'ARCHIVED'
  WHEN effective_version_id IS NULL THEN 'DRAFT' ELSE 'PUBLISHED' END`
const kbPublic = 'archived_at IS NULL AND effective_version_id IS NOT NULL AND restricted = 0'
const kbVisibility = `CASE WHEN ${kbPublic} THEN 'PUBLIC' ELSE 'PRIVATE' END`

// These projections are the complete set of fields allowed on the wire. Never serialize
// user documents, authentication fields, draft content or payment credentials here.
const projections = {
  users: {
    table: 'users',
    select: `id, username, display_name, upper(role) AS role, created_at,
      disabled AS is_banned, role = 'creator' AS is_creator,
      CASE WHEN role = 'creator' THEN 'APPROVED' WHEN creator_requested THEN 'PENDING' ELSE 'NONE' END AS creator_status,
      (SELECT COUNT(*) FROM knowledge_bases WHERE creator_id = users.id) AS kb_count`,
    stats: `COUNT(*) AS totalUsers, COUNT(*) FILTER (WHERE disabled = 0) AS activeUsers,
      COUNT(*) FILTER (WHERE role = 'creator') AS creators,
      COUNT(*) FILTER (WHERE creator_requested) AS pendingCreators,
      COUNT(*) FILTER (WHERE role = 'admin') AS admins`,
  },
  kbs: {
    table: 'knowledge_bases',
    select: `id, creator_id AS user_id, title, category, archived_at, cover AS icon, created_at, sale_status, sale_blocked, restricted,
      ${kbStatus} AS status, ${kbVisibility} AS visibility,
      (price30 > 0 OR price365 > 0) AS is_premium,
      (SELECT COUNT(*) FROM notes WHERE base_id = knowledge_bases.id AND status = 'published') AS note_count`,
    stats: `COUNT(*) AS total, COUNT(*) FILTER (WHERE ${kbStatus} = 'PUBLISHED') AS published,
      COUNT(*) FILTER (WHERE ${kbStatus} = 'DRAFT') AS draft, COUNT(archived_at) AS archived,
      COUNT(*) FILTER (WHERE ${kbPublic}) AS public,
      COUNT(*) FILTER (WHERE price30 > 0 OR price365 > 0) AS premium`,
  },
  orders: {
    table: 'orders',
    select: `id, buyer_id AS userId, reference AS orderNumber, title AS materialTitle, term_days AS termDays,
      amount / 100.0 AS amount, 'CNY' AS currency, provider, paid_at AS paidAt, created_at AS createdAt, updated_at AS updatedAt,
      CASE WHEN status = 'cancelled' THEN 'CANCELED' ELSE upper(status) END AS status,
      EXISTS (SELECT 1 FROM grants WHERE order_id = orders.id AND buyer_id = orders.buyer_id
        AND base_id = orders.base_id AND revoked_at IS NULL) AS hasAccessGrant`,
    stats: `COUNT(*) AS totalOrders, COUNT(*) FILTER (WHERE status = 'paid') AS paidOrders,
      COUNT(*) FILTER (WHERE status = 'pending') AS pendingOrders, 0 AS failedOrders,
      COUNT(*) FILTER (WHERE status = 'refunded') AS refundedOrders,
      COUNT(*) FILTER (WHERE status IN ('paid', 'refunded') AND paid_at IS NOT NULL) AS confirmedOrders,
      TOTAL(amount) FILTER (WHERE status = 'paid' AND paid_at IS NOT NULL) AS net,
      TOTAL(amount) FILTER (WHERE status = 'refunded' AND paid_at IS NOT NULL) AS refunded`,
  },
}

function filter(resource: Resource, values: URLSearchParams, search: string) {
  const conditions: string[] = []
  const bindings: string[] = []
  function add(sql: string, value: string) {
    if (value && value !== 'all') {
      conditions.push(sql)
      bindings.push(value)
    }
  }
  const value = (key: string) => values.get(key)?.trim().toLowerCase() || 'all'
  if (resource === 'users') {
    add('role = ?', value('role'))
    const creator = value('creator')
    if (creator === 'pending') conditions.push('creator_requested = 1')
    if (creator === 'creator') conditions.push("role = 'creator'")
    if (creator === 'non-creator') conditions.push("role <> 'creator'")
  } else if (resource === 'kbs') {
    if (value('archived') === '1') conditions.push('archived_at IS NOT NULL')
    if (value('archived') === '0') conditions.push('archived_at IS NULL')
    add('category = ?', values.get('category')?.trim() || '')
    add(`${kbStatus} = upper(?)`, value('status'))
    add(`${kbVisibility} = upper(?)`, value('visibility'))
  } else {
    const status = z.enum(['all', 'pending', 'paid', 'failed', 'canceled', 'cancelled', 'refunded']).parse(value('status'))
    add('status = ?', status === 'canceled' ? 'cancelled' : status)
    add('lower(provider) = ?', value('provider'))
  }
  if (search) {
    const columns = { users: ['username', 'display_name'], kbs: ['title', 'description'], orders: ['reference', 'id', 'title'] }
    conditions.push(`(${columns[resource].map((column) => `instr(lower(${column}), lower(?)) > 0`).join(' OR ')})`)
    bindings.push(...columns[resource].map(() => search))
  }
  return { conditions, bindings }
}

async function list(resource: Resource, request: Request) {
  const values = new URL(request.url).searchParams
  const exporting = resource === 'orders' && values.get('export') === '1'
  const { page, pageSize, search } = params.parse({
    page: exporting ? '1' : values.get('page') ?? undefined,
    pageSize: exporting ? '500' : values.get('pageSize') ?? values.get('limit') ?? undefined,
    search: values.get('search') ?? values.get('q') ?? '',
  })
  const { table, select, stats } = projections[resource]
  const { conditions, bindings } = filter(resource, values, search)
  const scope = resource === 'users' ? "email NOT LIKE '%@deleted.openknowbase.invalid'" : '1'
  const from = `FROM ${table} WHERE ${[scope, ...conditions].join(' AND ')}`
  const db = await database()
  const count = db.prepare(`SELECT COUNT(*) AS total ${from}`)
  const [records, matches, summary, categories] = await db.batch<Row>([
    db.prepare(`SELECT ${select} ${from} ORDER BY id DESC LIMIT ? OFFSET ?`).bind(...bindings, pageSize, (page - 1) * pageSize),
    bindings.length ? count.bind(...bindings) : count,
    db.prepare(`SELECT ${stats} FROM ${table} WHERE ${scope}`),
    ...(resource === 'kbs' ? [db.prepare('SELECT DISTINCT category FROM knowledge_bases ORDER BY category')] : []),
  ])
  const total = Number(matches.results[0].total)
  const totalPages = Math.ceil(total / pageSize)
  const pagination = {
    total, page, pageSize, totalPages, hasPrevious: page > 1, hasNext: page < totalPages,
    outOfRange: page > Math.max(totalPages, 1),
  }
  const rows = records.results
  if (resource === 'users') {
    const users = rows.map((row) => ({ ...row, is_creator: !!row.is_creator, is_banned: !!row.is_banned }))
    return { users, stats: summary.results[0], pagination }
  }
  if (resource === 'kbs') {
    const knowledgeBases = rows.map((row) => ({
      ...row, restricted: !!row.restricted, sale_blocked: !!row.sale_blocked, is_premium: !!row.is_premium,
      knowledge_notes: [{ count: row.note_count }],
    }))
    return { knowledgeBases, categories: categories.results.map((row) => row.category), stats: summary.results[0], pagination }
  }
  const { net, refunded, ...counts } = summary.results[0]
  const orderStats = {
    ...counts, refundTotalsUnavailable: false,
    totalRevenueByCurrency: { CNY: (Number(net) + Number(refunded)) / 100 },
    netRevenueByCurrency: { CNY: Number(net) / 100 }, refundedRevenueByCurrency: { CNY: Number(refunded) / 100 },
  }
  const orders = rows.map((row) => ({
    ...row, source: 'product', orderStatus: row.status, hasAccessGrant: !!row.hasAccessGrant,
    paymentConfirmed: !!row.paidAt && (row.status === 'PAID' || row.status === 'REFUNDED'),
    canRefund: sandboxEnabled() && row.provider === 'sandbox' && row.status === 'PAID' && !!row.paidAt && !!row.hasAccessGrant,
  }))
  const range = { loaded: rows.length, limit: pageSize, total, scope: exporting ? 'filtered-first-500' : 'page' }
  return { orders, productOrders: orders, stats: orderStats, productOrderStats: orderStats, pagination, range }
}

const refund = z.strictObject({
  orderNumber: z.string().trim().regex(/^[a-zA-Z0-9-]{1,128}$/),
  reason: z.string().trim().min(1).max(500),
})

export async function adminRequest(request: Request, resource: Resource | 'refund' | 'categories' | 'reports') {
  const write = request.method !== 'GET' && request.method !== 'HEAD'
  if (write && !sameOrigin(request)) return orderResponse({ error: '请求来源无效。' }, 403)
  try {
    const user = await viewer()
    if (!user) return orderResponse({ error: '请先登录。' }, 401)
    if (user.role !== 'admin' || user.disabled) return orderResponse({ error: '需要管理员权限。' }, 403)
    if (resource === 'categories') return await categoriesRequest(request, user.id)
    if (resource === 'reports') return await reportsRequest(request, user.id)
    if (resource !== 'refund') return orderResponse(await list(resource, request))
    const { orderNumber, reason } = refund.parse(await request.json().catch(() => null))
    await refundOrder(orderNumber, reason)
    for (const path of ['/admin/orders', '/admin/content-review', '/account/orders', '/account/library']) {
      revalidatePath(path)
    }
    return orderResponse({ status: 'accepted', orderNumber, idempotent: false, providerAlreadyRefunded: false })
  } catch (error) {
    if (error instanceof z.ZodError) return orderResponse({ error: '请求参数无效。' }, 400)
    if (error instanceof OrderError) return orderResponse({ error: '该订单当前无法退款。' }, 409)
    return orderResponse({ error: '服务暂不可用。' }, 500)
  }
}
