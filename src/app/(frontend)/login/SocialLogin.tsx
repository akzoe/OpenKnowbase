import Link from 'next/link'
import { cn } from '@/lib/cn'
import { cookies } from 'next/headers'
import { legalVersion } from '@/app/(frontend)/legal/version'
import { viewer } from '@/lib/auth'
import { normalizeEmail, safeReturnTo } from '@/lib/identity'
import { linkedProviders } from '@/lib/social-accounts'
import { feedback, feedbackCookie } from '@/lib/social-http'
import { socialConfig, type Provider } from '@/lib/social-provider'
import styles from '../_identity/identity.module.css'

const providers = ['google', 'apple'] as const
const labels = { google: 'Google', apple: 'Apple' }

async function SocialForm({ returnTo, linked }: { returnTo: string; linked?: Provider[] }) {
  const status = (await cookies()).get(feedbackCookie)?.value
  const message = status && Object.hasOwn(feedback, status) ? feedback[status as keyof typeof feedback] : null
  const available = providers.filter(provider => socialConfig(provider) && !linked?.includes(provider))
  const unavailable = providers.filter(provider => !linked?.includes(provider) && !available.includes(provider))
  const title = linked ? 'Link a sign-in method' : 'Other sign-in methods'
  return (
    <section className={cn('stack', styles.social)} aria-label={title}>
      <h2>{title}</h2>
      {message && <p role={status === 'linked' ? 'status' : 'alert'}
        className={cn(status === 'linked' ? 'notice' : 'error')}>{message}</p>}
      {linked?.map(provider => <p key={provider}>Linked {labels[provider]}</p>)}
      {linked?.includes('apple') && (
        <p className="muted">After deleting your account, follow{' '}
          <a href="https://support.apple.com/en-us/102571" target="_blank" rel="noopener noreferrer">Apple’s instructions</a>{' '}
          to revoke access in your device settings.
        </p>
      )}
      {unavailable.length > 0 && (
        <p className="muted">{unavailable.map(p => labels[p]).join(', ')} sign-in isn’t configured.</p>
      )}
      {available.length > 0 && (
        <form method="post" action="/api/auth/social/start" className="stack" aria-label={title}>
          <input type="hidden" name="intent" value={linked ? 'link' : 'login'} />
          <input type="hidden" name="legalVersion" value={legalVersion} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <p className="muted">{linked
            ? 'Authorize the same email as your account here. Once linked, you can sign in this way.'
            : 'First-time sign-in creates a reader account with your verified email. You must be at least 14 to register. Already registered? Sign in first and link this method in Profile.'}</p>
          <div className={styles.consent}>
            <input type="checkbox" name="consent" id="social-consent" required aria-describedby="social-policies" />
            <p>
              <label htmlFor="social-consent">I’ve read and agree to</label>
              <span id="social-policies">{' '}
                <Link href="/legal/terms" target="_blank" rel="noopener">the Terms of Service</Link> and{' '}
                <Link href="/legal/privacy" target="_blank" rel="noopener">the Privacy Policy</Link> ({legalVersion})
              </span>
            </p>
          </div>
          {available.map(provider => (
            <button type="submit" key={provider} className="btn secondary" name="provider" value={provider}>
              {linked ? `Link ${labels[provider]}` : `Continue with ${labels[provider]}`}
            </button>
          ))}
        </form>
      )}
    </section>
  )
}

export async function SocialLogin({ returnTo }: { returnTo: string }) {
  return <SocialForm returnTo={safeReturnTo(returnTo)} />
}

export async function SocialBindings() {
  const user = await viewer()
  if (!user || user.role === 'admin' || !normalizeEmail(user.email)) return null
  const linked = await linkedProviders(user.id).catch(() => null)
  if (!linked) return <p className="notice">Couldn’t load sign-in options. Try again later.</p>
  return <SocialForm returnTo="/account/profile" linked={linked} />
}
