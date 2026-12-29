import { viewer } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'

// These badges are a display hint only. The reader checks access independently.
type Badge = {
  id: number
  username: string | null
  displayName: string | null
  subscribed: number
  noteCount: number
  sampleId: number | null
  sampleTitle: string | null
}

// Bind the whole page once to stay below D1's parameter limit, including on long feeds.
export async function cardBadges(ids: number[]) {
  const [reader, db] = await Promise.all([viewer(), database()])
  const now = new Date().toISOString()
  const { results } = await db.prepare(`
    SELECT b.id, u.username, u.display_name AS displayName, EXISTS (
      SELECT 1 FROM grants g JOIN orders o ON o.id = g.order_id
      WHERE g.base_id = b.id AND g.buyer_id = ? AND g.starts_at <= ? AND g.ends_at > ?
        AND (g.revoked_at IS NULL OR g.revoked_at > ?) AND o.status = 'paid'
        AND o.paid_at IS NOT NULL AND o.buyer_id = g.buyer_id AND o.base_id = g.base_id
    ) AS subscribed, (
      SELECT COUNT(*) FROM notes n WHERE n.base_id = b.id AND n.status = 'published' AND n.restricted = 0
    ) AS noteCount, sample.id AS sampleId, sample.title AS sampleTitle
    FROM knowledge_bases b JOIN users u ON b.creator_id = u.id
    LEFT JOIN notes sample ON sample.id = (
      SELECT n.id FROM notes n
      WHERE n.base_id = b.id AND n.status = 'published' AND n.audience = 'public' AND n.restricted = 0
        AND u.username <> '' AND EXISTS (
          SELECT 1 FROM product_versions v WHERE v.id = b.effective_version_id AND v.base_id = b.id
            AND v.status = 'approved' AND (v.price30 > 0 OR v.price365 > 0)
        )
      ORDER BY n.position, n.id LIMIT 1
    )
    WHERE u.role = 'creator' AND u.disabled = 0 AND b.restricted = 0 AND b.sale_blocked = 0
      AND b.sale_status = 'active' AND b.effective_version_id IS NOT NULL
      AND b.id IN (SELECT value FROM json_each(?))
  `).bind(reader?.id ?? null, now, now, now, JSON.stringify(ids)).all<Badge>()
  const badges = new Map(results.map((badge) => [badge.id, badge]))
  return { badges, readerId: reader?.id }
}
