import { database } from '@/packages/storage/server'
import { sameOrigin } from '@/packages/http/origin'
import type { Event } from './contract'

const names = new Set<string>([
  'discovery_impression', 'discovery_click', 'discovery_search_submit', 'discovery_no_results',
] satisfies Event['eventName'][])
const uuid = /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i
const headers = { 'Cache-Control': 'private, no-store' }

async function readEvent(request: Request) {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (type !== 'application/json' || !request.body) return null
  const reader = request.body.getReader()
  const bytes = new Uint8Array(4096)
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (length + value.byteLength > bytes.length) {
      await reader.cancel()
      return null
    }
    bytes.set(value, length)
    length += value.byteLength
  }
  const input: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)))
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const { eventName, journeyId, knowledgeBaseId, resultCount } = input as Record<string, unknown>
  if (typeof eventName !== 'string' || !names.has(eventName)) return null
  if (typeof journeyId !== 'string' || !uuid.test(journeyId)) return null
  const id = typeof knowledgeBaseId === 'string' && /^[1-9]\d*$/.test(knowledgeBaseId)
    ? Number(knowledgeBaseId) : knowledgeBaseId
  return {
    eventName,
    journeyId: journeyId.toLowerCase(),
    base: typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null,
    count: typeof resultCount === 'number' && Number.isInteger(resultCount) &&
      resultCount >= 0 && resultCount <= 1000 ? resultCount : null,
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: 'Invalid verification request.' }, { status: 403, headers })
  const event = await readEvent(request).catch(() => null)
  if (!event) return Response.json({ error: 'Invalid event' }, { status: 400, headers })
  try {
    const db = await database()
    const now = Date.now()
    // One atomic budget check and write. Unknown or unavailable bases are never linked.
    await db.prepare(`
      INSERT INTO discovery_events (event_name, journey_id, knowledge_base_id, result_count, created_at)
      SELECT ?, ?, (
        SELECT b.id FROM knowledge_bases b JOIN users u ON u.id = b.creator_id
        WHERE b.id = ? AND b.effective_version_id IS NOT NULL AND b.sale_status = 'active'
          AND b.restricted = 0 AND b.sale_blocked = 0 AND u.disabled = 0 AND u.role = 'creator'
      ), ?, ?
      WHERE (SELECT COUNT(*) FROM discovery_events WHERE journey_id = ? AND created_at > ?) < 120
    `).bind(event.eventName, event.journeyId, event.base, event.count, now, event.journeyId, now - 60_000).run()
    return new Response(null, { status: 204, headers })
  } catch {
    return Response.json({ error: 'Couldn’t record event' }, { status: 500, headers })
  }
}
