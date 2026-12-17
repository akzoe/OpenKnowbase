import { v1Response } from '@/packages/http/responses'
import type { ServiceFailureCode, ServiceResult } from './service'

const statuses: Record<ServiceFailureCode, number> = {
  VALIDATION_FAILED: 400, UNAUTHORIZED: 401, FORBIDDEN: 403,
  NOT_FOUND: 404, CONFLICT: 409, INTERNAL_ERROR: 500,
}

export function failure(request: Request, code: ServiceFailureCode, message: string, details?: unknown) {
  return v1Response(request, null, statuses[code], { code, message, details })
}

export function reply(request: Request, outcome: ServiceResult<unknown>, status = 200) {
  if (outcome.ok === false) return failure(request, outcome.code, outcome.message, outcome.details)
  return outcome.replayed
    ? v1Response(request, outcome.data, 200, null, { replayed: true })
    : v1Response(request, outcome.data, status)
}

export function missing(request: Request) {
  return failure(request, 'NOT_FOUND', 'Subsite or resource not found')
}

export async function body(request: Request): Promise<unknown> {
  const text = await request.text()
  if (!text && request.method === 'DELETE') return {}
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new SyntaxError('Expected JSON')
  }
  return JSON.parse(text)
}
