import 'server-only'

export async function isReady(): Promise<boolean> {
  try {
    const { database } = await import('@/packages/storage/server')
    const db = await database()
    // An empty, migrated database is ready. A missing binding or table is not.
    const probes = [
      db.prepare(`SELECT u.disabled, b.archived_at, n.section_id, s.position, b.effective_version_id, b.sale_blocked, v.price30,
        n.published_at, o.reference, g.revoked_at, h.opened_at, a.action, l.refund_status, e.event_id
      FROM users u, knowledge_bases b, product_versions v, notes n, kb_sections s, orders o,
        grants g, reading_history h, audit_events a, payment_ledger l, payment_events e LIMIT 0`),
      db.prepare(`SELECT l.retry_count,l.retry_at,l.refund_busy_until,l.channel_scope,reconciliation_runs.provider
      FROM payment_ledger l, email_challenges, email_limits,
      email_sandbox_users, social_identities, social_flows, creator_terms, order_shares, revenue_entries, creator_settlements,
      reconciliation_runs, reconciliation_items, reconciliation_reviews, order_support, support_replies LIMIT 0`),
    ]
    const results = await db.batch(probes)
    return results.length === probes.length && results.every(result => result.success === true)
  } catch {
    return false
  }
}
