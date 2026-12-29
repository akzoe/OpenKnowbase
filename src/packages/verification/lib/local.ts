import 'server-only'
import { siteOrigin } from '@/packages/http/origin'

export const sandboxPhone = '+8613800000099'

export function sandboxRecoveryEnabled() {
  const origin = siteOrigin()
  return (!process.env.OKB_ENV || process.env.OKB_ENV === 'local') &&
    process.env.OKB_LOCAL === '1' && process.env.OKB_SANDBOX === '1' &&
    !!process.versions?.node && !process.versions?.workerd && globalThis.navigator?.userAgent !== 'Cloudflare-Workers' &&
    !!origin && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)
}
