import 'server-only'
import { base64url } from 'jose'
import { cookies } from 'next/headers'
import { legalVersion } from '@/packages/legal/version'
import { viewer } from '@/packages/identity/session'
import { database } from '@/packages/storage/server'
import { normalizeEmail, safeReturnTo } from '@/packages/identity/addresses'
import { sameOrigin, siteOrigin } from '@/packages/http/origin'
import { acceptIdentity } from '@/packages/social/accounts'
import { authorizationURL, digest, exchangeCode, randomToken, socialConfig } from '@/packages/social/provider'

const browserCookie = '__Host-okb-social-browser'
const callbackCookie = '__Host-okb-social-callback'
const cookie = { path: '/', secure: true, httpOnly: true, sameSite: 'lax' } as const
const lifetime = 600
const profile = '/account/profile'
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }
export const feedbackCookie = '__Host-okb-social-status'
export const feedback = {
  config: 'This sign-in method is unavailable. Sign in by email.',
  consent: 'Read and accept the Terms of Service and Privacy Policy first.',
  expired: 'Authorization canceled or expired. Start again in the original browser.',
  email: 'No valid verified email received. Check authorization or sign in by email.',
  existing: 'This email already has an account. Use your original sign-in method, then link it in Profile. You can reset your password by email.',
  blocked: 'Account unavailable. Contact support.',
  conflict: 'Couldn’t link. Choose an unlinked account with the same email you use here.',
  linked: 'Linked. You can use this method next time you sign in.',
  failed: 'Couldn’t complete authorization. Try again or sign in by email.',
}

type Status = keyof typeof feedback

type Flow = { link_user: number | null; return_to: string; nonce: string }

function redirect(location: string) {
  return new Response(null, { status: 303, headers: { ...headers, Location: location } })
}

async function notice(status: Status, target = '/login') {
  const store = await cookies()
  store.set(feedbackCookie, status, { ...cookie, maxAge: 45 })
  return redirect(target)
}

function providerName(value: unknown) {
  return value === 'google' || value === 'apple' ? value : null
}

function flowProof(provider: string, state: string, browser: string) {
  return digest(`${provider}:${state}:${browser}:${legalVersion}`)
}

export async function startSocial(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403, headers })
  const data = await request.formData().catch(() => null)
  const provider = providerName(data?.get('provider'))
  const link = data?.get('intent') === 'link'
  const returnTo = link ? profile : safeReturnTo(data?.get('returnTo'))
  const target = link ? profile : `/login?returnTo=${encodeURIComponent(returnTo)}`
  if (!provider || !data || (!link && data.get('intent') !== 'login')) return notice('failed', target)
  const config = socialConfig(provider)
  if (!config) return notice('config', target)
  if (data.get('consent') !== 'on' || data.get('legalVersion') !== legalVersion) return notice('consent', target)
  try {
    const user = await viewer()
    if (link ? !user || user.role === 'admin' || !normalizeEmail(user.email) : user) {
      return notice('blocked', target)
    }
    const browser = randomToken()
    const state = randomToken()
    const nonce = randomToken()
    const proof = await flowProof(provider, state, browser)
    const url = await authorizationURL(config, state, nonce, browser)
    const db = await database()
    const now = Date.now()
    await db.batch([
      db.prepare('DELETE FROM social_flows WHERE expires <= ?').bind(now),
      db.prepare(`INSERT INTO social_flows(proof, nonce, return_to, link_user, expires)
        VALUES (?, ?, ?, ?, ?)`).bind(proof, nonce, returnTo, user?.id ?? null, now + lifetime * 1000),
    ])
    const store = await cookies()
    store.set(browserCookie, browser, { ...cookie, maxAge: lifetime })
    store.set(feedbackCookie, '', { ...cookie, maxAge: 0 })
    return redirect(url.href)
  } catch {
    return notice('failed', target)
  }
}

// A cross-site POST lacks the Lax session cookie. Resume on a top-level GET without putting the code in a URL.
export async function receiveSocial(request: Request, name: string) {
  const provider = providerName(name)
  if (!provider || !socialConfig(provider)) return notice('config')
  const form = await request.formData().catch(() => null)
  const state = form?.get('state')
  const code = form?.has('error') ? '' : form?.get('code')
  if (!form || typeof state !== 'string' || !/^[\w-]{43}$/.test(state) ||
      typeof code !== 'string' || code.length > 2048 || form.getAll('code').length > 1 ||
      form.getAll('state').length !== 1) return notice('expired')
  const value = base64url.encode(JSON.stringify({ provider, state, code }))
  if (value.length > 3500) return notice('expired')
  const store = await cookies()
  store.set(callbackCookie, value, { ...cookie, maxAge: 60 })
  return redirect(`${siteOrigin()}/api/auth/social/complete`)
}

export async function completeSocial() {
  const store = await cookies()
  const browser = store.get(browserCookie)?.value
  const value = store.get(callbackCookie)?.value
  store.set(callbackCookie, '', { ...cookie, maxAge: 0 })
  if (!browser || !value) return notice('expired')
  let target = '/login'
  try {
    const { provider: name, state, code } = JSON.parse(new TextDecoder().decode(base64url.decode(value)))
    const provider = providerName(name)
    if (!provider || typeof state !== 'string' || typeof code !== 'string') return notice('expired')
    const config = socialConfig(provider)
    if (!config) return notice('config')
    const proof = await flowProof(provider, state, browser)
    const db = await database()
    const flow = await db.prepare(`DELETE FROM social_flows WHERE proof = ? AND expires > ?
      RETURNING link_user, return_to, nonce`).bind(proof, Date.now()).first<Flow>()
    if (!flow) return notice('expired')
    store.set(browserCookie, '', { ...cookie, maxAge: 0 })
    const returnTo = safeReturnTo(flow.return_to)
    target = flow.link_user === null ? `/login?returnTo=${encodeURIComponent(returnTo)}` : profile
    if (!code) return notice('expired', target)
    const user = await viewer()
    if ((user?.id ?? null) !== flow.link_user || user?.role === 'admin') return notice('expired', target)
    const identity = await exchangeCode(config, code, flow.nonce, browser)
    if (!identity) return notice('email', target)
    const result = await acceptIdentity(provider, identity, flow.link_user)
    if (result !== 'signedIn') return notice(result, target)
    return redirect(returnTo)
  } catch {
    return notice('failed', target)
  }
}

export type { Provider } from './provider'

export function signInMethods(linked?: import('./provider').Provider[]) {
  const providers = ['google', 'apple'] as const
  const available = providers.filter(provider => socialConfig(provider) && !linked?.includes(provider))
  const unavailable = providers.filter(provider => !linked?.includes(provider) && !available.includes(provider))
  return { available, unavailable }
}
