import {
  applyCommand, newSite, rejected, snapshot, validate, validSlug, type SiteState, type Snapshot,
} from '@/packages/subsites/lib/domain'
import type { Pagination, SubsiteCommandInput, SubsiteCommandResult, SubsiteRepository } from '@/packages/subsites/lib/repository'
import { contentActions } from './actions'
import type { Subsite, SubsiteAuditRecord, SubsiteMemberRole, SubsiteOrderAttribution, SubsiteVersion } from '@/packages/subsites/lib/types'

function paginate<T>(rows: T[], { page, limit }: Pagination) {
  return { rows: rows.slice((page - 1) * limit, page * limit), total: rows.length }
}

// Match JSON equality for replay even if the caller reorders object keys.
async function requestHash(input: SubsiteCommandInput) {
  const json = JSON.stringify([input.payload, input.expectedRevision], (_, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
  })
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json))
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
}

type Change = { audit: string; snapshot: string; version_no: number }
function toVersion(row: Change): SubsiteVersion {
  const audit: SubsiteAuditRecord = JSON.parse(row.audit)
  return {
    id: audit.id, subsiteId: audit.subsiteId, versionNo: row.version_no,
    publishedBy: audit.actorId, createdAt: audit.occurredAt, snapshot: JSON.parse(row.snapshot),
  }
}

export function createD1SubsiteRepository(db: D1Database): SubsiteRepository {
  async function load(id: string): Promise<SiteState | null> {
    const row = await db.prepare('SELECT state FROM subsites WHERE id = ?')
      .bind(id).first<{ state: string }>()
    return row && JSON.parse(row.state)
  }

  async function loadSite(column: 'id' | 'slug', value: string): Promise<Subsite | null> {
    const row = await db.prepare(`SELECT json_extract(state, '$.site') AS site,
      CASE WHEN (SELECT COUNT(*) FROM json_each(state) WHERE key = 'site') > 1
        THEN state END AS duplicate_state
      FROM subsites WHERE ${column} = ?`)
      .bind(value).first<{ site: string | null; duplicate_state: string | null }>()
    if (!row) return null
    if (row.duplicate_state) return JSON.parse(row.duplicate_state).site ?? null
    return row.site === null ? null : JSON.parse(row.site)
  }

  async function roleOf(userId: string) {
    if (!/^[1-9]\d*$/.test(userId)) return null
    const user = await db.prepare('SELECT role FROM users WHERE id = ? AND disabled = 0')
      .bind(userId).first<{ role: string }>()
    return user?.role ?? null
  }

  // A product is permanently one-to-one with its knowledge base. Both resource kinds
  // use the base id and must still have an eligible, effective product before publish.
  async function availableResources(state: SiteState, extra?: unknown) {
    const ids = state.placements.map((p) => p.resourceId)
    if (typeof extra === 'string') ids.push(extra)
    if (!ids.length) return new Set<string>()
    const { results } = await db.prepare(`SELECT b.id FROM knowledge_bases b
      JOIN users u ON u.id = b.creator_id AND u.disabled = 0 AND u.role = 'creator'
      JOIN product_versions v ON v.id = b.effective_version_id AND v.base_id = b.id AND v.status = 'approved'
      WHERE b.id IN (SELECT value FROM json_each(?)) AND b.sale_status = 'active'
      AND b.restricted = 0 AND b.sale_blocked = 0`).bind(JSON.stringify(ids)).all<{ id: number }>()
    return new Set(results.map(({ id }) => String(id)))
  }

  async function getVersion(id: string, versionNo: number) {
    const row = await db.prepare(`SELECT audit, version_no, snapshot FROM subsite_changes
      WHERE subsite_id = ? AND version_no = ?`).bind(id, versionNo).first<Change>()
    return row && toVersion(row)
  }

  async function executeCommand(input: SubsiteCommandInput): Promise<SubsiteCommandResult> {
    const { actorId, action, payload, expectedRevision } = input
    const actorRole = await roleOf(actorId)
    if (!actorRole) return rejected('FORBIDDEN')
    const admin = actorRole === 'admin'
    const creating = action === 'create_subsite'
    const now = new Date().toISOString()
    const scope = creating ? 'create' : String(payload.subsiteId)
    const key = input.idempotencyKey ? `${scope}:${action}:${input.idempotencyKey}` : null
    const hash = key ? await requestHash(input) : null

    async function replay(): Promise<SubsiteCommandResult | null> {
      if (!key) return null
      const row = await db.prepare(`SELECT request_hash, revision, result FROM subsite_changes
        WHERE actor_id = ? AND request_key = ?`).bind(actorId, key)
        .first<{ request_hash: string; revision: number; result: string }>()
      if (!row) return null
      if (row.request_hash !== hash) return { status: 'conflict', code: 'IDEMPOTENCY_CONFLICT' }
      return { status: 'replayed', revision: row.revision, extra: JSON.parse(row.result) }
    }

    const previous = await replay()
    if (previous) return previous
    let state: SiteState
    if (creating) {
      const { ownerId, name, slug } = payload
      if (typeof ownerId !== 'string' || typeof name !== 'string' || !name.trim() || name.length > 120 ||
          typeof slug !== 'string' || !validSlug(slug)) return rejected('INVALID_INPUT')
      if (!admin && ownerId !== actorId) return rejected('FORBIDDEN')
      if (!(await roleOf(ownerId))) return rejected('OWNER_NOT_FOUND')
      state = newSite(slug, name.trim(), ownerId, actorId, now)
    } else {
      const current = await load(scope)
      if (!current) return { status: 'not_found', code: 'SUBSITE_NOT_FOUND' }
      state = current
      // Recheck the role against the very revision we will compare-and-set.
      const role = state.members.find((m) => m.userId === actorId)?.role
      if (!admin && role !== 'owner' && !(role === 'editor' && contentActions.has(action))) {
        return rejected('FORBIDDEN')
      }
      if (expectedRevision !== undefined && state.site.revision !== expectedRevision) {
        return await replay() ?? { status: 'conflict', code: 'REVISION_CONFLICT', revision: state.site.revision }
      }
      if (action === 'add_member' || action === 'transfer_ownership') {
        if (typeof payload.userId !== 'string' || !(await roleOf(payload.userId))) return rejected('USER_NOT_FOUND')
      }
      if (action === 'record_order_attribution') {
        // Only attribute a real purchase by the actor on a published placement.
        const order = await db.prepare(`SELECT o.id FROM orders o JOIN subsite_changes c
          ON c.subsite_id = ? AND c.version_no = ?
          JOIN json_each(c.snapshot, '$.placements') p ON json_extract(p.value, '$.resource_id') = CAST(o.base_id AS TEXT)
          WHERE o.reference = ? AND o.buyer_id = ?`).bind(scope, state.site.currentVersionNo,
          String(payload.orderNumber), actorId).first()
        if (!order || state.site.status !== 'published') return { status: 'not_found', code: 'ORDER_NOT_FOUND' }
      }
    }

    const { site } = state
    const resources = action === 'publish' || action === 'create_placement' || action === 'update_placement'
      ? await availableResources(state, 'resourceId' in payload ? payload.resourceId : undefined) : new Set<string>()
    const restore = action === 'restore_version' ? await getVersion(site.id, Number(payload.versionNo)) : null
    const outcome = applyCommand(state, input, now, resources, (restore?.snapshot as Snapshot) ?? null)
    if (outcome.status !== 'changed') return outcome
    const revision = ++site.revision
    site.updatedAt = now
    const encoded = JSON.stringify(state)
    // D1 caps a single row at 2 MB. Leave room for metadata and UTF-8 text.
    if (new TextEncoder().encode(encoded).length > 1_900_000) return rejected('SITE_TOO_LARGE')
    const mutation = crypto.randomUUID()
    const audit: SubsiteAuditRecord = {
      id: mutation, subsiteId: site.id, actorId, action, targetType: outcome.type,
      targetId: outcome.id, occurredAt: now, details: { revision },
    }
    const publish = action === 'publish'
    // D1 executes batches atomically. A failed CAS affects zero rows without throwing,
    // so every following insert must also match this request's unique mutation id.
    const statements = [
      creating
        ? db.prepare('INSERT INTO subsites (id, slug, revision, state, mutation_id) VALUES (?, ?, ?, ?, ?)')
            .bind(site.id, site.slug, revision, encoded, mutation)
        : db.prepare('UPDATE subsites SET slug = ?, revision = ?, state = ?, mutation_id = ? WHERE id = ? AND revision = ?')
            .bind(site.slug, revision, encoded, mutation, site.id, revision - 1),
      db.prepare(`INSERT INTO subsite_changes
        (id, subsite_id, revision, actor_id, action, audit, version_no, snapshot, request_key, request_hash, result)
        SELECT mutation_id, id, revision, ?, ?, ?, ?, ?, ?, ?, ? FROM subsites WHERE id = ? AND mutation_id = ?`)
        .bind(actorId, action, JSON.stringify(audit), publish ? site.currentVersionNo : null,
          publish ? JSON.stringify(snapshot(state)) : null, key, hash, JSON.stringify(outcome.extra), site.id, mutation),
    ]
    if (action === 'record_order_attribution') {
      statements.push(db.prepare(`INSERT INTO subsite_orders (order_number, subsite_id, attributed_at)
        SELECT ?, id, ? FROM subsites WHERE id = ? AND mutation_id = ?`)
        .bind(outcome.id, now, site.id, mutation))
    }
    try {
      const [write] = await db.batch(statements)
      if (write.meta.changes === 1) return { status: 'ok', revision, extra: outcome.extra }
    } catch (error) {
      // Concurrent creators can hit the slug or request-key constraint first.
      const retried = await replay()
      if (retried) return retried
      if (String(error).includes('subsites.slug')) return rejected('SLUG_TAKEN')
      if (String(error).includes('subsite_orders.order_number')) return rejected('ORDER_ALREADY_ATTRIBUTED')
      throw error
    }
    return await replay() ?? { status: 'conflict', code: 'REVISION_CONFLICT' }
  }

  async function listSites({ page, limit }: Pagination, userId?: string) {
    const where = userId !== undefined ? `WHERE EXISTS (SELECT 1 FROM json_each(state, '$.members') m
      WHERE json_extract(m.value, '$.userId') = ?)` : ''
    const args = userId !== undefined ? [userId] : []
    const rows = db.prepare(`SELECT json_extract(state, '$.site') AS site FROM subsites
      ${where} ORDER BY json_extract(state, '$.site.updatedAt') DESC, id LIMIT ? OFFSET ?`)
      .bind(...args, limit, (page - 1) * limit)
    const count = db.prepare(`SELECT COUNT(*) AS total FROM subsites ${where}`).bind(...args)
    const [sites, totals] = await db.batch([rows, count]) as [D1Result<{ site: string }>, D1Result<{ total: number }>]
    return { rows: sites.results.map(({ site }) => JSON.parse(site) as Subsite), total: totals.results[0].total }
  }

  async function listChanges(id: string, { page, limit }: Pagination, versions: boolean) {
    const where = `WHERE subsite_id = ?${versions ? ' AND version_no IS NOT NULL' : ''}`
    const columns = versions ? 'audit, version_no, snapshot' : 'audit'
    const rows = db.prepare(`SELECT ${columns} FROM subsite_changes ${where}
      ORDER BY revision DESC LIMIT ? OFFSET ?`).bind(id, limit, (page - 1) * limit)
    const count = db.prepare(`SELECT COUNT(*) AS total FROM subsite_changes ${where}`).bind(id)
    const [changes, totals] = await db.batch([rows, count]) as [D1Result<Change>, D1Result<{ total: number }>]
    return { results: changes.results, total: totals.results[0].total }
  }

  const orderQuery = `SELECT order_number AS orderNumber, subsite_id AS subsiteId,
    attributed_at AS attributedAt FROM subsite_orders WHERE subsite_id = ?`
  return {
    executeCommand,
    getVersion,
    getSubsite: (id) => loadSite('id', id),
    getSubsiteBySlug: (slug) => loadSite('slug', slug),
    async isPlatformAdmin(id) {
      const role = await roleOf(id)
      return role === null ? null : role === 'admin'
    },
    async getMemberRole(id, userId) {
      const row = await db.prepare(`SELECT json_extract(m.value, '$.role') AS role
        FROM subsites s, json_each(s.state, '$.members') m
        WHERE s.id = ? AND json_extract(
          CASE WHEN m.type = 'object' THEN m.value ELSE '{}' END, '$.userId'
        ) = ? LIMIT 1`)
        .bind(id, userId).first<{ role: SubsiteMemberRole }>()
      return row?.role ?? null
    },
    listSubsitesForUser: (id, pagination) => listSites(pagination, id),
    listAllSubsites: (pagination) => listSites(pagination),
    listMembers: async (id, pagination) => paginate((await load(id))?.members ?? [], pagination),
    listPages: async (id, pagination) => paginate((await load(id))?.pages ?? [], pagination),
    listNavigationItems: async (id, pagination) => paginate((await load(id))?.navigation ?? [], pagination),
    listPlacements: async (id, pagination) => paginate((await load(id))?.placements ?? [], pagination),
    getPage: async (id, page) => (await load(id))?.pages.find((p) => p.id === page) ?? null,
    getNavigationItem: async (id, item) => (await load(id))?.navigation.find((n) => n.id === item) ?? null,
    getPlacement: async (id, item) => (await load(id))?.placements.find((p) => p.id === item) ?? null,
    async validateDraft(id) {
      const state = await load(id)
      if (!state) return { valid: false, issues: [{ code: 'SUBSITE_NOT_FOUND' }] }
      return validate(state, await availableResources(state))
    },
    async listAuditRecords(id, pagination) {
      const { results, total } = await listChanges(id, pagination, false)
      return { rows: results.map((r) => JSON.parse(r.audit) as SubsiteAuditRecord), total }
    },
    async listVersions(id, pagination) {
      const { results, total } = await listChanges(id, pagination, true)
      return { rows: results.map(toVersion), total }
    },
    async insertPageView({ subsiteId, pageId, viewerId, path }) {
      await db.prepare(`INSERT INTO subsite_views (id, subsite_id, page_id, viewer_id, path, viewed_at)
        VALUES (?, ?, ?, ?, ?, ?)`).bind(crypto.randomUUID(), subsiteId, pageId, viewerId, path,
          new Date().toISOString()).run()
    },
    async analytics(id, since) {
      const [byDay, byPage] = await db.batch([
        db.prepare(`SELECT substr(viewed_at, 1, 10) AS day, COUNT(*) AS count FROM subsite_views
          WHERE subsite_id = ? AND viewed_at >= ? GROUP BY day ORDER BY day`).bind(id, since),
        db.prepare(`SELECT page_id AS pageId, COUNT(*) AS count FROM subsite_views
          WHERE subsite_id = ? AND viewed_at >= ? AND page_id IS NOT NULL GROUP BY page_id`).bind(id, since),
      ]) as [D1Result<{ day: string; count: number }>, D1Result<{ pageId: string; count: number }>]
      const orders = await db.prepare(`SELECT COUNT(*) AS attributed, COUNT(CASE WHEN o.status = 'paid' THEN 1 END) AS paid
        FROM subsite_orders a JOIN orders o ON o.reference = a.order_number
        WHERE a.subsite_id = ? AND a.attributed_at >= ?`).bind(id, since).first()
      const total = byDay.results.reduce((sum, row) => sum + row.count, 0)
      return { pageViews: { total, byDay: byDay.results, byPage: byPage.results }, orders }
    },
    async listOrderAttributions(id, { page, limit }) {
      const { results } = await db.prepare(`${orderQuery} ORDER BY attributed_at DESC LIMIT ? OFFSET ?`)
        .bind(id, limit, (page - 1) * limit).all<SubsiteOrderAttribution>()
      const count = await db.prepare('SELECT COUNT(*) AS total FROM subsite_orders WHERE subsite_id = ?')
        .bind(id).first<{ total: number }>()
      return { rows: results, total: count!.total }
    },
    getOrderAttribution: (id, number) => db.prepare(`${orderQuery} AND order_number = ?`)
      .bind(id, number).first<SubsiteOrderAttribution>(),
    async getProductOrders(numbers) {
      const { results } = await db.prepare(`SELECT o.reference AS orderNumber, CAST(o.buyer_id AS TEXT) AS readerId,
        o.status, o.created_at AS createdAt, g.ends_at AS expiresAt FROM orders o LEFT JOIN grants g ON g.order_id = o.id
        WHERE o.reference IN (SELECT value FROM json_each(?))`)
        .bind(JSON.stringify(numbers)).all<Awaited<ReturnType<SubsiteRepository['getProductOrders']>>[number]>()
      return results
    },
  }
}
