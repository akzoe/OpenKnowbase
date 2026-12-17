import 'server-only'
import { cms } from '@/packages/storage/server'
import { resolveGuestBuyer } from '@/packages/guest-orders/buyer'
import { phoneEmail } from '@/packages/identity/addresses'
import { siteOrigin } from '@/packages/http/origin'

export const sandboxPhone = '+8613800000099'
export function sandboxRecoveryEnabled() {
  const origin = siteOrigin()
  return (!process.env.OKB_ENV || process.env.OKB_ENV === 'local') &&
    process.env.OKB_LOCAL === '1' && process.env.OKB_SANDBOX === '1' &&
    !!process.versions?.node && !process.versions?.workerd && globalThis.navigator?.userAgent !== 'Cloudflare-Workers' &&
    !!origin && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)
}

// One disposable local reader, one pending challenge. The Payload reset token
// stays on this process and disappears on restart, expiry or an attempted use.
const lifetime = 5 * 60 * 1000
let pending: { id: number; code: string; token: string; expires: number } | undefined

export async function requestSandboxCode(phone: string): Promise<string> {
  if (!sandboxRecoveryEnabled() || phone !== sandboxPhone) throw new Error('Demo verification is unavailable.')
  const id = await resolveGuestBuyer(phone)
  const payload = await cms()
  const email = phoneEmail(phone)
  const user = await payload.findByID({ collection: 'users', id, depth: 0 })
  if (user.email !== email || user.role !== 'reader' || user.disabled || user.phone !== phone) {
    throw new Error('Couldn’t verify this account.')
  }
  const token = await payload.forgotPassword({
    collection: 'users',
    data: { email },
    disableEmail: true,
    expiration: lifetime,
  })
  if (!token) throw new Error('Couldn’t get a code.')
  const code = (crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).toString().padStart(6, '0')
  pending = { id, code, token, expires: Date.now() + lifetime }
  return code
}

export async function resetSandboxPassword(code: string, password: string) {
  const challenge = pending
  pending = undefined
  if (!sandboxRecoveryEnabled() || !challenge || challenge.expires <= Date.now() || challenge.code !== code) {
    throw new Error('Invalid or expired code.')
  }
  const payload = await cms()
  const user = await payload.findByID({ collection: 'users', id: challenge.id, depth: 0 })
  if (user.phone !== sandboxPhone || user.email !== phoneEmail(sandboxPhone) || user.disabled || user.role !== 'reader') {
    throw new Error('Couldn’t verify this account.')
  }
  const result = await payload.resetPassword({
    collection: 'users',
    data: { password, token: challenge.token },
    overrideAccess: true,
  })
  if (!result.token || result.user.id !== user.id || result.user.disabled || result.user.role !== 'reader') {
    throw new Error('Couldn’t sign in to this account.')
  }
  return result.token
}
