import 'server-only'

export function orderResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function isReady(): Promise<boolean> {
  try {
    const { database } = await import('@/lib/cms')
    const db = await database()
    // An empty, migrated database is ready. A missing binding or table is not.
    await db.prepare(`SELECT u.disabled, b.effective_version_id, b.sale_blocked, v.price30,
        n.published_at, o.reference, g.revoked_at, h.opened_at, a.action
      FROM users u, knowledge_bases b, product_versions v, notes n, orders o,
        grants g, reading_history h, audit_events a LIMIT 0`).first()
    return true
  } catch {
    return false
  }
}

export function v1Response(
  request: Request,
  data: unknown,
  status = 200,
  error: { code: string; message: string; details?: unknown } | null = null,
  meta: Record<string, unknown> = {},
) {
  const supplied = request.headers.get('x-request-id')
  const requestId = supplied && /^[A-Za-z0-9][\w.:-]{0,127}$/.test(supplied) ? supplied : crypto.randomUUID()
  return Response.json(
    { data, error, meta: { ...meta, requestId } },
    { status, headers: { 'Cache-Control': 'private, no-store', 'x-request-id': requestId } },
  )
}
