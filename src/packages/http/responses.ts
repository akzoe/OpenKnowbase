import 'server-only'

export function orderResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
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
