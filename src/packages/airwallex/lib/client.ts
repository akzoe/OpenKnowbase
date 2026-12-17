import 'server-only'
import { siteOrigin } from '@/packages/http/origin'

type Failure = 'disabled' | 'invalid_input' | 'invalid_event' | 'rejected' | 'unknown' | 'invalid_response'
export class AirwallexError extends Error {
  constructor(readonly code: Failure) {
    super(`Airwallex ${code}`)
  }
}

export function check(condition: unknown, code: Failure = 'invalid_response'): asserts condition {
  if (!condition) throw new AirwallexError(code)
}

export type Fields = Record<string, unknown>
export function record(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function identifier(value: unknown, prefix = ''): value is string {
  return typeof value === 'string' && value.startsWith(prefix) && value.length > prefix.length &&
    /^[a-zA-Z0-9_-]{1,255}$/.test(value)
}

export function cnyCents(value: unknown) {
  check(typeof value === 'number' && Number.isFinite(value))
  const cents = Math.round(value * 100)
  check(Number.isSafeInteger(cents) && cents / 100 === value)
  return cents
}

function configuration() {
  const mode = process.env.AIRWALLEX_ENV?.trim()
  const account = process.env.AIRWALLEX_ACCOUNT_ID?.trim()
  const client = process.env.AIRWALLEX_CLIENT_ID?.trim()
  const key = process.env.AIRWALLEX_API_KEY?.trim()
  const secret = process.env.AIRWALLEX_WEBHOOK_SECRET?.trim()
  const environment = process.env.OKB_ENV?.trim()
  const origin = siteOrigin()
  if (!identifier(account) || !client || !key || !secret || !origin || !process.env.OKB_SITE_URL?.trim() ||
      process.env.OKB_SANDBOX === '1' || (mode !== 'demo' && mode !== 'prod')) return null
  if (environment === 'production' || environment === 'staging') {
    if (process.env.OKB_LOCAL === '1' || !origin.startsWith('https://') ||
        (environment === 'production') !== (mode === 'prod')) return null
  } else if ((environment && environment !== 'local') || process.env.OKB_LOCAL !== '1' ||
      mode !== 'demo' || !process.versions?.node || process.versions?.workerd || globalThis.navigator?.userAgent === 'Cloudflare-Workers') return null
  return { mode, account, client, key, secret, origin,
    api: mode === 'prod' ? 'https://api.airwallex.com' : 'https://api.sandbox.airwallex.com' }
}

export function airwallexMode(): 'demo' | 'prod' | null {
  const value = configuration()
  return value ? value.mode === 'prod' ? 'prod' : 'demo' : null
}

export function airwallexEnabled() {
  return configuration() !== null
}

export function requireConfig() {
  const value = configuration()
  check(value, 'disabled')
  return value
}

type Settings = ReturnType<typeof requireConfig>
let cached: { mode: string; account: string; client: string; key: string; token: string; expires: number } | undefined

async function send(settings: Settings, path: string, headers: Record<string, string>, method: 'GET' | 'POST', body?: Fields) {
  try {
    const result = await fetch(settings.api + path, {
      method, headers: { ...headers, 'Content-Type': 'application/json', 'x-api-version': '2026-08-21' },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000),
      body: body && JSON.stringify(body),
    })
    if (result.status === 401) cached = undefined
    if (!result.ok) {
      if (result.status === 400 && method === 'POST') {
        const error: unknown = await result.json().catch(() => null)
        if (record(error) && ['duplicate_request_id', 'duplicate_request'].includes(String(error.code))) {
          throw new AirwallexError('unknown')
        }
      }
      throw new AirwallexError([400, 401, 403, 404].includes(result.status) ? 'rejected' : 'unknown')
    }
    const data: unknown = await result.json()
    check(record(data))
    return data
  } catch (error) {
    if (error instanceof AirwallexError) throw error
    throw new AirwallexError('unknown')
  }
}

async function accessToken(settings: Settings) {
  const { mode, account, client, key } = settings
  if (cached && cached.mode === mode && cached.account === account && cached.client === client &&
      cached.key === key && cached.expires > Date.now() + 60_000) return cached.token
  const data = await send(settings, '/api/v1/authentication/login', {
    'x-client-id': client, 'x-api-key': key, 'x-login-as': account,
  }, 'POST')
  const expires = typeof data.expires_at === 'string' ? Date.parse(data.expires_at) : NaN
  check(typeof data.token === 'string' && /^\S+$/.test(data.token) && expires > Date.now())
  cached = { mode, account, client, key, token: data.token, expires }
  return data.token
}

async function request(path: string, method: 'GET' | 'POST', body?: Fields) {
  check(/^\/api\/v1\/[a-zA-Z0-9_/-]+(?:\?[^#\s]*)?$/.test(path), 'invalid_input')
  const settings = requireConfig()
  const token = await accessToken(settings)
  return send(settings, path, { Authorization: `Bearer ${token}` }, method, body)
}

export function airwallexGet(path: string) {
  return request(path, 'GET')
}

export function post(path: string, body?: Fields) {
  return request(path, 'POST', body)
}
