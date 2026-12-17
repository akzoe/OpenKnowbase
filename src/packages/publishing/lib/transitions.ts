import type { product } from '../draft'
import type { z } from 'zod'
type ProductDraft = z.infer<typeof product>

export const approvedPrice = `v.id=? AND v.base_id=? AND v.status='approved' AND (v.price30>0 OR v.price365>0)`

// The preceding guarded write or its conditional audit must have changed exactly one row.
export function snapshot(db: D1Database, id: number, draft: ProductDraft) {
  return db.prepare(`INSERT INTO product_versions (base_id, title, description, category, price30, price365, status)
      SELECT ?, ?, ?, ?, ?, ?, 'pending' WHERE changes() = 1`)
      .bind(id, draft.title, draft.description, draft.category, draft.price30, draft.price365)
}
